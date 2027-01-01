#!/usr/bin/env python3
"""Generalized, backend-agnostic rclone bisync controller for personal vaults.

Python >= 3.10 stdlib only. Requires `rclone` installed on the host.
"""

from __future__ import annotations

import argparse
import fcntl
import json
import os
import re
import shutil
import subprocess as sp
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DEFAULT_INCLUDED_HIDDEN_DIRS = ['.kb', '.agents/skills']
NOSYNC_MARKERS = {'.nosync'}
COMMANDS = (
    'preview',
    'start',
    'status',
    'now',
    'dry-run',
    'conflicts',
    'notify-test',
    'pause',
    'resume',
    'rebaseline',
    'enable',
    'disable',
)


def require(ok: bool, message: str) -> None:
    if not ok:
        raise SystemExit(message)


def stamp() -> str:
    return datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')


def save(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f'{path.name}.tmp.{os.getpid()}')
    tmp.write_text(text, encoding='utf-8')
    tmp.replace(path)


def resolve_state_dir(
    cli_state_dir: str | None = None,
    env: dict[str, str] | None = None,
    platform: str | None = None,
) -> Path:
    if cli_state_dir:
        return Path(cli_state_dir).expanduser()
    environ = os.environ if env is None else env
    env_dir = environ.get('VAULT_SYNC_STATE_DIR')
    if env_dir:
        return Path(env_dir).expanduser()
    plat = sys.platform if platform is None else platform
    home = Path.home()
    if plat == 'darwin':
        return home / 'Library' / 'Application Support' / 'vault-sync'
    xdg_data = environ.get('XDG_DATA_HOME')
    if xdg_data:
        return Path(xdg_data).expanduser() / 'vault-sync'
    return home / '.local' / 'share' / 'vault-sync'


def normalize_root(raw: str) -> str:
    cleaned = raw.strip().replace('\\', '/').strip('/')
    require(bool(cleaned) and '..' not in cleaned.split('/'), f'Invalid sync root: {raw!r}')
    return cleaned


def validate_extra_bisync_args(extra_args: list[str]) -> list[str]:
    cleaned = [str(a) for a in extra_args]
    for arg in cleaned:
        lower = arg.strip().lower()
        if (
            lower == '--no-check-certificate'
            or lower.startswith('--no-check-certificate=')
            or lower == '--ftp-disable-tls'
            or lower.startswith('--ftp-disable-tls=')
        ):
            raise SystemExit(
                f'Refusing insecure transport flag in extra_bisync_args: {arg!r}. '
                'vault-sync requires verified encrypted transport.'
            )
    return cleaned


def load_settings(state_dir: Path) -> dict[str, Any]:
    cfg_path = state_dir / 'settings.json'
    require(cfg_path.is_file(), f'Missing settings file: {cfg_path}')
    raw = json.loads(cfg_path.read_text(encoding='utf-8'))
    require(isinstance(raw, dict), f'settings.json must be a JSON object: {cfg_path}')
    require(bool(raw.get('vault')), 'settings.json missing required "vault" path.')
    require(bool(raw.get('remote')), 'settings.json missing required "remote" (e.g. "vaultdrive:").')
    require(bool(raw.get('remote_path')), 'settings.json missing required "remote_path".')
    require(bool(raw.get('marker')), 'settings.json missing required "marker" filename.')

    remote = str(raw['remote']).strip()
    if not remote.endswith(':'):
        remote += ':'
    remote_path = str(raw['remote_path']).strip().strip('/')
    backup_path = str(raw.get('backup_path') or f'{remote_path}-versions').strip().strip('/')
    required_dirs = [normalize_root(r) for r in (raw.get('required_dirs') or [])]
    extra_included_paths = [normalize_root(p) for p in (raw.get('extra_included_paths') or [])]
    extra_bisync_args = validate_extra_bisync_args(raw.get('extra_bisync_args') or [])

    return {
        'vault': str(Path(str(raw['vault'])).expanduser()),
        'remote': remote,
        'remote_path': remote_path,
        'backup_path': backup_path,
        'rclone_config': raw.get('rclone_config') or None,
        'required_dirs': required_dirs,
        'extra_included_paths': extra_included_paths,
        'marker': str(raw['marker']).strip(),
        'rclone': str(raw.get('rclone') or 'rclone'),
        'max_delete': int(raw.get('max_delete', 10)),
        'extra_excluded_paths': [normalize_root(p) for p in (raw.get('extra_excluded_paths') or [])],
        'extra_bisync_args': extra_bisync_args,
        'launchagent_label': str(raw.get('launchagent_label') or 'com.vault-sync.default'),
        'notifier_cmd': str(raw['notifier_cmd']) if raw.get('notifier_cmd') else None,
    }


def resolve_rclone_config(state_dir: Path, settings: dict[str, Any]) -> Path:
    override = settings.get('rclone_config')
    if override:
        return Path(str(override)).expanduser()
    return state_dir / 'rclone.conf'


def remote_dest(settings: dict[str, Any]) -> str:
    remote = settings['remote']
    if not remote.endswith(':'):
        remote += ':'
    return f"{remote}{settings['remote_path'].strip('/')}"


def remote_backup_dest(settings: dict[str, Any]) -> str:
    remote = settings['remote']
    if not remote.endswith(':'):
        remote += ':'
    backup_path = settings.get('backup_path') or f"{settings['remote_path'].strip('/')}-versions"
    return f"{remote}{str(backup_path).strip('/')}"


def run_rclone(
    state_dir: Path,
    settings: dict[str, Any],
    *args: str | Path,
    capture: bool = False,
    **kwargs: Any,
) -> str | None:
    # Never inherit ambient rclone options like RCLONE_DELETE_EXCLUDED.
    env = {k: v for k, v in os.environ.items() if not k.startswith('RCLONE_')}
    subcmd = str(args[0]) if args else ''
    config = os.devnull if subcmd == 'lsjson' else str(resolve_rclone_config(state_dir, settings))
    cmd = [settings.get('rclone', 'rclone'), '--config', config, *[str(a) for a in args]]
    result = sp.run(
        cmd,
        check=True,
        env=env,
        text=True,
        stdout=sp.PIPE if capture else None,
        **kwargs,
    )
    return result.stdout


def _is_truthy_flag(value: Any) -> bool:
    return value is True or (isinstance(value, str) and value.strip().lower() in ('true', '1', 'yes'))


def validate_remote_transport(
    dumped: dict[str, Any],
    remote_name: str,
    _visited: set[str] | None = None,
) -> str:
    visited = set() if _visited is None else _visited
    if remote_name in visited:
        raise SystemExit(f'Cyclic rclone remote reference involving {remote_name!r}.')
    visited.add(remote_name)

    section = dumped.get(remote_name)
    if not isinstance(section, dict) or not isinstance(section.get('type'), str) or not section['type'].strip():
        raise SystemExit(f'Failed to detect rclone remote type: remote {remote_name!r} not found in config.')
    rtype = section['type'].strip().lower()

    if _is_truthy_flag(section.get('no_check_certificate')):
        raise SystemExit(
            f'Refusing insecure remote {remote_name!r}: no_check_certificate disables TLS verification.'
        )

    for key in ('url', 'endpoint', 'host'):
        val = section.get(key)
        if isinstance(val, str) and val.strip().lower().startswith('http://'):
            raise SystemExit(
                f'Refusing unencrypted remote {remote_name!r}: {key} uses plaintext http://. Use https:// instead.'
            )

    if rtype == 'ftp':
        has_tls = _is_truthy_flag(section.get('tls')) or _is_truthy_flag(section.get('explicit_tls'))
        if not has_tls or _is_truthy_flag(section.get('disable_tls')):
            raise SystemExit(
                f'Refusing unencrypted FTP remote {remote_name!r}: enable FTPS (tls/explicit_tls) or use SFTP/HTTPS.'
            )

    if rtype == 'http':
        url = str(section.get('url') or '').strip().lower()
        if not url.startswith('https://'):
            raise SystemExit(
                f'Refusing unencrypted HTTP remote {remote_name!r}: url must use https://.'
            )

    if rtype in ('crypt', 'alias', 'chunker', 'compress', 'hasher'):
        underlying = section.get('remote')
        if isinstance(underlying, str) and ':' in underlying:
            inner_name = underlying.split(':', 1)[0].strip()
            if inner_name:
                validate_remote_transport(dumped, inner_name, visited)
    elif rtype == 'union':
        upstreams = str(section.get('upstreams') or '').split()
        for spec in upstreams:
            if ':' in spec:
                inner_name = spec.split(':', 1)[0].strip()
                if inner_name:
                    validate_remote_transport(dumped, inner_name, visited)

    return rtype


def detect_remote_type(state_dir: Path, settings: dict[str, Any]) -> str:
    remote_name = settings['remote'].rstrip(':')
    try:
        raw = run_rclone(state_dir, settings, 'config', 'dump', capture=True, timeout=15)
        dumped = json.loads(raw or '{}')
    except (OSError, sp.SubprocessError, ValueError) as exc:
        raise SystemExit(f'Failed to detect rclone remote type for {remote_name!r}: {exc}') from exc
    if not isinstance(dumped, dict):
        raise SystemExit(f'Failed to detect rclone remote type for {remote_name!r}: invalid config dump.')
    return validate_remote_transport(dumped, remote_name)


def compile_rules(vault: Path, settings: dict[str, Any]) -> str:
    agents_md = vault / 'AGENTS.md'
    require(agents_md.is_file(), 'Vault unavailable or missing AGENTS.md.')
    require(not agents_md.is_symlink(), 'Refusing linked AGENTS.md.')

    root_entries = {p.name.casefold() for p in vault.iterdir()} if vault.is_dir() else set()
    require(
        not (root_entries & NOSYNC_MARKERS),
        'Vault root contains .nosync; refusing to sync.',
    )

    ignore_file = vault / '.vaultignore'
    require(ignore_file.is_file(), f'Missing .vaultignore in vault: {ignore_file}')
    require(not ignore_file.is_symlink(), 'Refusing linked .vaultignore.')
    lines = [
        s.strip()
        for s in ignore_file.read_text(encoding='utf-8').splitlines()
        if s.strip() and not s.lstrip().startswith('#')
    ]
    require(all(s.startswith('- ') for s in lines), 'Use only "- <pattern>" rules in .vaultignore.')

    # Compile local markers into symmetric exclusions. --exclude-if-present alone
    # is unsafe for bisync because only one side might hold the marker.
    skip = {s[2:-1].casefold() for s in lines if s.endswith('/') and '/' not in s[2:-1]}
    excluded = {normalize_root(p) for p in settings.get('extra_excluded_paths', [])}
    excluded_cf = {p.casefold() for p in excluded}

    def fail(error: OSError) -> None:
        raise error

    def walk_tree(base: Path) -> None:
        for current_path, dirs, files in os.walk(base, onerror=fail):
            rel = Path(current_path).relative_to(vault).as_posix()
            if any(name.casefold() in NOSYNC_MARKERS for name in dirs + files):
                excluded.add(rel)
                dirs.clear()
                continue
            dirs[:] = [
                d
                for d in dirs
                if d.casefold() not in skip and f'{rel}/{d}'.casefold() not in excluded_cf
            ]
            for name in dirs + files:
                if (Path(current_path) / name).is_symlink():
                    excluded.add(f'{rel}/{name}')

    for req_dir in [normalize_root(r) for r in settings.get('required_dirs', [])]:
        cursor = vault
        for seg in Path(req_dir).parts:
            cursor = cursor / seg
            require(cursor.exists(), f'Missing required sync directory: {req_dir}')
            require(not cursor.is_symlink(), f'Refusing symlinked required directory: {req_dir}')
        require(cursor.is_dir(), f'Required sync path is not a directory: {req_dir}')

    # Included hidden paths (core vault hidden dirs + optional extra_included_paths).
    included_hidden_dirs: list[str] = []
    seen_hidden: set[str] = set()
    for raw_hidden in [*DEFAULT_INCLUDED_HIDDEN_DIRS, *settings.get('extra_included_paths', [])]:
        norm = normalize_root(raw_hidden)
        if norm.casefold() not in seen_hidden:
            seen_hidden.add(norm.casefold())
            included_hidden_dirs.append(norm)

    for hidden_root_file in ('.vlock-vault', '.vlock-private'):
        if (vault / hidden_root_file).is_symlink():
            excluded.add(hidden_root_file)

    for hidden_rel in included_hidden_dirs:
        cursor = vault
        exists = True
        ancestor_nosync = False
        parts = Path(hidden_rel).parts
        for idx, seg in enumerate(parts):
            cursor = cursor / seg
            if not cursor.exists() and not cursor.is_symlink():
                exists = False
                break
            require(not cursor.is_symlink(), f'Refusing symlinked included path: {hidden_rel}')
            if idx < len(parts) - 1 and cursor.is_dir():
                if any(entry.name.casefold() in NOSYNC_MARKERS for entry in cursor.iterdir()):
                    ancestor_nosync = True
        if not exists:
            continue
        if ancestor_nosync:
            excluded.add(hidden_rel)
            continue
        if cursor.is_dir():
            walk_tree(cursor)

    # Walk all non-hidden top-level entries (temp/, workspace/, documents/, organizer/,
    # and any custom folders), skipping top-level local-* directories.
    for entry in sorted(vault.iterdir(), key=lambda p: p.name):
        name = entry.name
        name_cf = name.casefold()
        if name.startswith('.'):
            continue
        if entry.is_symlink():
            excluded.add(name)
            continue
        if entry.is_dir():
            if name_cf.startswith('local-'):
                continue
            if name_cf in skip or name_cf in excluded_cf:
                continue
            walk_tree(entry)

    marker = settings['marker']
    require(
        bool(marker) and '/' not in marker and '\\' not in marker,
        f'Invalid access check marker filename: {marker!r}',
    )

    fixed = [
        '+ /' + marker,
        '- /.vaultignore',
        '- .nosync',
        '- .nosync/',
        '- .git',
        '- .git/',
        '- /local-*/',
    ]
    for name in sorted(excluded):
        require(not re.search(r'[?*\[\]{}\\\r\n]', name), f'Unsupported marker/link path: {name!r}')
        fixed.extend(['- /' + name, '- /' + name + '/'])

    return '\n'.join(
        fixed
        + lines
        + [
            *[f'+ /{p}/**' for p in included_hidden_dirs],
            '+ /.vlock-vault',
            '+ /.vlock-vault.conflict*',
            '+ /.vlock-private',
            '- /.*',
            '- /.*/',
            '',
        ]
    )


def filter_args(state_dir: Path, filename: str = 'effective.rules') -> list[str]:
    return ['--filter-from', str(state_dir / filename), '--ignore-case', '--skip-links']


def summarize_inventory(
    rows: list[dict[str, Any]],
    grouped_prefixes: list[str] | None = None,
) -> list[tuple[str, int, int]]:
    prefixes = sorted(
        [
            normalize_root(p)
            for p in (grouped_prefixes or DEFAULT_INCLUDED_HIDDEN_DIRS)
            if '/' in normalize_root(p)
        ],
        key=len,
        reverse=True,
    )
    buckets: dict[str, list[int]] = {}
    for row in rows:
        rel = str(row.get('Path', ''))
        size = int(row.get('Size', 0))
        label = None
        for pref in prefixes:
            if rel == pref or rel.startswith(f'{pref}/'):
                label = pref
                break
        if label is None:
            label = rel.split('/', 1)[0] if '/' in rel else '(root)'
        entry = buckets.setdefault(label, [0, 0])
        entry[0] += 1
        entry[1] += size
    ordered_keys = sorted(k for k in buckets if k != '(root)')
    if '(root)' in buckets:
        ordered_keys.append('(root)')
    return [(k, buckets[k][0], buckets[k][1]) for k in ordered_keys]


def inventory(state_dir: Path, vault: Path, settings: dict[str, Any]) -> None:
    raw = run_rclone(
        state_dir,
        settings,
        'lsjson',
        vault,
        '-R',
        '--files-only',
        *filter_args(state_dir),
        capture=True,
    )
    rows = json.loads(raw or '[]')
    manifest = state_dir / 'preview.txt'
    save(
        manifest,
        ''.join(f"{int(r['Size']):12}  {r['Path']}\n" for r in sorted(rows, key=lambda x: x['Path'])),
    )
    grouped = [*DEFAULT_INCLUDED_HIDDEN_DIRS, *settings.get('extra_included_paths', [])]
    for label, count, total_bytes in summarize_inventory(rows, grouped):
        print(f'{label:18} {count:5} files   {total_bytes / 2**20:10.1f} MiB')
    print('Local file list (bytes):', manifest)
    require(any(r.get('Path') == 'AGENTS.md' for r in rows), 'AGENTS.md excluded; check filters.')


def conflict_paths(state_dir: Path, vault: Path, settings: dict[str, Any]) -> set[str]:
    raw = run_rclone(
        state_dir,
        settings,
        'lsjson',
        vault,
        '-R',
        '--files-only',
        *filter_args(state_dir, 'active.rules'),
        capture=True,
        timeout=30,
    )
    rows = json.loads(raw or '[]')
    return {r['Path'] for r in rows if re.search(r'\.conflict\d+$', r.get('Path', ''))}


def build_bisync_args(
    vault: Path,
    state_dir: Path,
    settings: dict[str, Any],
    *,
    remote_type: str | None,
    baseline: bool = False,
    dry: bool = False,
) -> list[str]:
    args: list[str] = [
        'bisync',
        str(vault),
        remote_dest(settings),
        *filter_args(state_dir),
        '--check-access',
        '--check-filename',
        settings['marker'],
        '--compare',
        'size,modtime,checksum',
        '--conflict-resolve',
        'none',
        '--conflict-loser',
        'num',
        '--max-delete',
        str(settings.get('max_delete', 10)),
        '--recover',
        '--resilient',
        '--backup-dir1',
        str(state_dir / 'versions'),
        '--backup-dir2',
        remote_backup_dest(settings),
        '--suffix',
        '.' + stamp(),
        '--verbose',
    ]
    if remote_type == 'drive':
        args.extend(['--drive-skip-gdocs', '--drive-skip-shortcuts', '--drive-use-trash'])
    args.extend(validate_extra_bisync_args(settings.get('extra_bisync_args', [])))
    if baseline:
        # Never choose between differing overlapping files during a rebaseline.
        args.extend(['--resync', '--immutable'])
    if dry:
        args.append('--dry-run')
    return args


def run_bisync(
    state_dir: Path,
    vault: Path,
    settings: dict[str, Any],
    *,
    baseline: bool = False,
    dry: bool = False,
    lock_fd: int | None = None,
) -> None:
    remote_type = detect_remote_type(state_dir, settings)
    work = state_dir / 'bisync'
    args = build_bisync_args(
        vault, state_dir, settings, remote_type=remote_type, baseline=baseline, dry=False
    )
    if dry:
        # Never let a failed dry run invalidate the live listing pair.
        with tempfile.TemporaryDirectory(dir=state_dir) as scratch:
            if work.exists():
                shutil.copytree(work, scratch, dirs_exist_ok=True)
            run_rclone(state_dir, settings, *args, '--workdir', scratch, '--dry-run')
        return

    args.extend(['--workdir', str(work)])
    extra_kwargs: dict[str, Any] = {}
    if lock_fd is not None:
        extra_kwargs['pass_fds'] = (lock_fd,)

    if baseline:
        run_rclone(state_dir, settings, *args, **extra_kwargs)
    else:
        log = state_dir / 'sync.log'
        if log.exists() and log.stat().st_size > 5_000_000:
            log.replace(state_dir / 'sync.log.1')
        with log.open('a', encoding='utf-8') as out:
            run_rclone(state_dir, settings, *args, stderr=out, **extra_kwargs)


def notification_status(settings: dict[str, Any]) -> str:
    notifier = settings.get('notifier_cmd')
    if not notifier:
        return 'disabled'
    try:
        return sp.check_output([notifier, '--status'], text=True, timeout=4).strip()
    except (OSError, sp.SubprocessError):
        return 'unavailable'


def notify(state_dir: Path, settings: dict[str, Any], kind: str, title: str, message: str) -> bool:
    notifier = settings.get('notifier_cmd')
    if not notifier:
        return False
    # Never place filenames, raw exceptions, or remote-controlled strings in notifications.
    try:
        sp.run([notifier, kind, title, message], check=True, timeout=60 if kind == 'test' else 12)
    except (OSError, sp.SubprocessError) as exc:
        print('Vault Sync notification failed:', exc, file=sys.stderr)
        save(
            state_dir / 'last-notification',
            stamp() + ' failed; check notifier_cmd and run vault-sync notify-test',
        )
        return False
    save(state_dir / 'last-notification', stamp() + ' ' + kind + ' submitted')
    return True


def alert_state(state_dir: Path) -> dict[str, Any]:
    try:
        state = json.loads((state_dir / 'alerts.json').read_text(encoding='utf-8'))
        if isinstance(state, dict):
            return state
    except (FileNotFoundError, ValueError):
        pass
    return {}


def update_alerts(
    state_dir: Path,
    vault: Path | None,
    settings: dict[str, Any],
    error: BaseException | None = None,
) -> None:
    state = alert_state(state_dir)
    if error is not None:
        state['failures'] = state.get('failures', 0) + 1
        blocked = not isinstance(error, sp.CalledProcessError) or error.returncode == 7
        if not state.get('warned') and (blocked or state['failures'] >= 2):
            title = 'Sync blocked' if blocked else 'Sync failed repeatedly'
            state['warned'] = notify(
                state_dir,
                settings,
                'failure',
                title,
                'Local and remote vault may differ. Run vault-sync status for details.',
            )
    else:
        state['failures'] = 0
        if state.pop('warned', False):
            notify(
                state_dir,
                settings,
                'recovery',
                'Sync recovered',
                'The latest sync completed. Check vault-sync conflicts for competing edits.',
            )

    if vault is not None and (state_dir / 'active.rules').exists() and vault.is_dir():
        try:
            current = conflict_paths(state_dir, vault, settings)
        except (OSError, sp.SubprocessError, ValueError) as exc:
            print('Conflict check failed:', exc, file=sys.stderr)
            if error is None and not state.get('scan_warned'):
                state['scan_warned'] = notify(
                    state_dir,
                    settings,
                    'scan',
                    'Conflict check failed',
                    'Sync finished, but conflict detection failed. Run vault-sync conflicts.',
                )
        else:
            state.pop('scan_warned', None)
            known = set(state.get('announced', [])) & current
            count = len(current)
            if current - known and notify(
                state_dir,
                settings,
                'conflict',
                'Conflicting edits',
                f'Conflict copies: {count}. Run vault-sync conflicts to review them.',
            ):
                known = current
            state['announced'] = sorted(known)
            state['copies'] = count
    save(state_dir / 'alerts.json', json.dumps(state))


def report_sync(
    state_dir: Path,
    vault: Path | None,
    settings: dict[str, Any],
    error: BaseException | None = None,
) -> None:
    try:
        update_alerts(state_dir, vault, settings, error)
    except Exception as exc:
        print('Alert processing failed:', exc, file=sys.stderr)


def confirm(message: str) -> None:
    require(sys.stdin.isatty() and input(message + ' Type YES: ') == 'YES', 'Cancelled.')


def schedule_launchagent(state_dir: Path, settings: dict[str, Any], *, enable: bool) -> None:
    require(
        sys.platform == 'darwin',
        'LaunchAgent scheduling is only supported on macOS. Use cron or systemd timers on Linux.',
    )
    label = settings['launchagent_label']
    plist = Path.home() / 'Library' / 'LaunchAgents' / f'{label}.plist'
    domain = f'gui/{os.getuid()}'
    service = f'{domain}/{label}'
    loaded = (
        sp.run(['launchctl', 'print', service], stdout=sp.DEVNULL, stderr=sp.DEVNULL).returncode == 0
    )
    if enable:
        source_plist = state_dir / 'agent.plist'
        require(source_plist.is_file(), f'Missing LaunchAgent plist file: {source_plist}')
        plist.parent.mkdir(parents=True, exist_ok=True)
        plist.write_bytes(source_plist.read_bytes())
        if not loaded:
            sp.run(['launchctl', 'bootstrap', domain, str(plist)], check=True)
        print('LaunchAgent enabled.')
    else:
        if loaded:
            sp.run(['launchctl', 'bootout', service], check=True)
        plist.unlink(missing_ok=True)
        print('LaunchAgent disabled. State and files preserved.')


def start_sync(state_dir: Path, vault: Path, settings: dict[str, Any]) -> None:
    inventory(state_dir, vault, settings)
    cfg = resolve_rclone_config(state_dir, settings)
    remote = settings['remote']
    remotes = (
        (run_rclone(state_dir, settings, 'listremotes', capture=True) or '').splitlines()
        if cfg.exists()
        else []
    )
    require(
        remote in remotes,
        f'Remote {remote!r} is not configured in {cfg}. '
        f'Run: {settings["rclone"]} --config "{cfg}" config',
    )
    detect_remote_type(state_dir, settings)

    dest = remote_dest(settings)
    remote_path = settings['remote_path'].strip('/')
    parent_remote = remote + (str(Path(remote_path).parent) if '/' in remote_path else '')
    if parent_remote.endswith('.'):
        parent_remote = remote
    leaf = remote_path.split('/')[-1]

    names = (
        run_rclone(state_dir, settings, 'lsf', parent_remote, '--max-depth', '1', capture=True)
        or ''
    ).splitlines()
    matches = [n for n in names if n.rstrip('/').casefold() == leaf.casefold()]
    require(not matches or matches == [f'{leaf}/'], f'Ambiguous remote folder name for {dest!r}.')

    marker = vault / settings['marker']
    require(not marker.is_symlink(), 'Invalid access check marker.')
    if matches:
        entries = (
            run_rclone(state_dir, settings, 'lsf', dest, '--max-depth', '1', capture=True) or ''
        ).splitlines()
        require(
            (not entries and not marker.exists()) or (marker.is_file() and marker.name in entries),
            f'Remote {dest} is not empty. Refusing to merge. Use a fresh remote folder.',
        )
    else:
        require(not marker.exists(), 'Previous initialization detected. Verify remote before starting.')

    confirm(f'Review preview.txt and remote {dest}. Initialize baseline sync?')
    if not marker.exists():
        marker.write_text('Access check for vault-sync. Do not remove.\n', encoding='utf-8')
    run_rclone(state_dir, settings, 'copyto', marker, f'{dest}/{marker.name}', '--immutable')


def execute_command(
    cmd: str,
    state_dir: Path,
    vault: Path,
    settings: dict[str, Any],
    *,
    lock_fd: int | None,
) -> None:
    active = state_dir / 'active.rules'
    paused = state_dir / 'paused'
    dest = remote_dest(settings)

    if cmd == 'status':
        label = settings['launchagent_label']
        plist = Path.home() / 'Library' / 'LaunchAgents' / f'{label}.plist'
        print(f'{vault} <-> {dest}')
        print(
            'Initialized:',
            active.exists(),
            '| Paused:',
            paused.exists(),
            '| LaunchAgent installed:',
            plist.exists() if sys.platform == 'darwin' else 'n/a',
        )
        print('Notifications:', notification_status(settings))
        alerts = alert_state(state_dir)
        print(
            'Consecutive failures:',
            alerts.get('failures', 0),
            '| Conflict copies at last check:',
            alerts.get('copies', 'unknown'),
        )
        if alerts.get('scan_warned'):
            print('Conflict scan failed. Run vault-sync conflicts.')
        for name in ('last-success', 'last-attempt', 'last-notification'):
            if (state_dir / name).exists():
                print(name + ':', (state_dir / name).read_text(encoding='utf-8'))
        print('Logs, manifest and state:', state_dir)
        return

    if cmd == 'disable':
        schedule_launchagent(state_dir, settings, enable=False)
        return
    if cmd == 'pause':
        paused.touch()
        print('Paused.')
        return
    if cmd not in ('start', 'preview'):
        require(active.exists(), 'Not initialized. Run vault-sync start in Terminal.')
    if cmd == 'conflicts':
        print('\n'.join(sorted(conflict_paths(state_dir, vault, settings))) or 'No local conflict copies in scope.')
        return

    current = compile_rules(vault, settings)
    save(state_dir / 'effective.rules', current)

    if cmd == 'preview':
        inventory(state_dir, vault, settings)
        return
    if cmd == 'start':
        require(not active.exists(), 'Already initialized. Use now or resume.')
        start_sync(state_dir, vault, settings)
    elif cmd == 'rebaseline':
        inventory(state_dir, vault, settings)
        run_bisync(state_dir, vault, settings, baseline=True, dry=True, lock_fd=lock_fd)
        confirm('Rebuild baseline? One-sided files will be copied, including previously deleted files.')
    else:
        require(
            current == active.read_text(encoding='utf-8'),
            'Scope changed. Review vault-sync preview, then vault-sync rebaseline.',
        )
        if cmd == 'enable':
            schedule_launchagent(state_dir, settings, enable=True)
            return
        if cmd == 'resume':
            paused.unlink(missing_ok=True)
            print('Resumed. Use vault-sync now for immediate sync.')
            return
        if cmd == 'dry-run':
            run_bisync(state_dir, vault, settings, dry=True, lock_fd=lock_fd)
            return

    baseline = cmd in ('start', 'rebaseline')
    if baseline:
        require(compile_rules(vault, settings) == current, 'Scope changed during review. Start again.')
        paused.touch()
    save(state_dir / 'last-attempt', stamp() + ' ' + cmd + ' (in progress or interrupted)')
    run_bisync(state_dir, vault, settings, baseline=baseline, lock_fd=lock_fd)
    if baseline:
        save(active, current)
    save(state_dir / 'last-success', stamp())
    save(state_dir / 'last-attempt', stamp() + ' ' + cmd + ' OK')
    if cmd == 'start':
        paused.unlink(missing_ok=True)
        print('Initial baseline sync completed. Run `vault-sync enable` (macOS) or configure cron/systemd for periodic sync.')
    elif cmd == 'rebaseline':
        print('Baseline rebuilt; still paused. Review then run vault-sync resume.')
    else:
        print('Sync completed. Check vault-sync conflicts for competing edits.')


def run_cli(argv: list[str] | None = None) -> None:
    os.umask(0o077)
    parser = argparse.ArgumentParser(description='Hardened rclone bisync controller for a personal vault.')
    parser.add_argument('--state-dir', default=None, help='Override state directory (default: OS app data dir or VAULT_SYNC_STATE_DIR).')
    parser.add_argument('command', choices=[*COMMANDS, 'tick'])
    ns = parser.parse_args(argv)

    state_dir = resolve_state_dir(cli_state_dir=ns.state_dir)
    state_dir.mkdir(parents=True, exist_ok=True)
    cmd = ns.command

    with (state_dir / 'lock').open('a', encoding='utf-8') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit('Another vault-sync command is active.')

        vault: Path | None = None
        settings: dict[str, Any] = {'notifier_cmd': None}
        if cmd in ('tick', 'now') and (state_dir / 'paused').exists():
            require(cmd == 'tick', 'Paused. Run vault-sync resume first.')
            return

        try:
            settings = load_settings(state_dir)
            vault = Path(settings['vault'])

            if cmd == 'notify-test':
                require(
                    notify(
                        state_dir,
                        settings,
                        'test',
                        'Vault Sync test',
                        'Sync failures and new conflicts will appear here.',
                    ),
                    'Notification test failed or notifier_cmd is not configured.',
                )
                print('Test notification accepted.')
                return

            execute_command(cmd, state_dir, vault, settings, lock_fd=lock.fileno())
            if cmd in ('tick', 'now', 'start', 'rebaseline'):
                report_sync(state_dir, vault, settings)
        except (Exception, SystemExit) as exc:
            if cmd in ('tick', 'now') and not (state_dir / 'paused').exists():
                report_sync(state_dir, vault, settings, exc)
            if cmd in ('tick', 'now', 'start', 'rebaseline'):
                save(state_dir / 'last-attempt', stamp() + f' {cmd} failed: {exc}')
            raise SystemExit(f'{exc}\nSee {state_dir}/sync.log or run vault-sync status.') from exc


if __name__ == '__main__':
    run_cli()
