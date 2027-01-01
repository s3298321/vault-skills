import importlib.util
import json
import os
import plistlib
import stat
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPT_PATH = REPO_ROOT / 'skills' / 'vault-remote-sync' / 'scripts' / 'vault-sync.py'
ASSETS_DIR = REPO_ROOT / 'skills' / 'vault-remote-sync' / 'assets'


def load_vault_sync():
    if not SCRIPT_PATH.is_file():
        raise FileNotFoundError(f'Missing script: {SCRIPT_PATH}')
    spec = importlib.util.spec_from_file_location('vault_sync_mod', SCRIPT_PATH)
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


def make_vault(base: Path, roots=('workspace', 'documents', '.kb', 'organizer', '.agents/skills')):
    vault = base / 'vault'
    vault.mkdir(parents=True, exist_ok=True)
    (vault / 'AGENTS.md').write_text('# Vault\n', encoding='utf-8')
    (vault / '.vaultignore').write_text(
        '# comment\n- *.vlock*\n- .vlock-private\n- .vlock-vault*\n- node_modules/\n',
        encoding='utf-8',
    )
    for r in roots:
        (vault / r).mkdir(parents=True, exist_ok=True)
    return vault


def base_settings(vault: Path, **overrides):
    cfg = {
        'vault': str(vault),
        'remote': 'vaultdrive:',
        'remote_path': 'my-vault',
        'backup_path': 'my-vault-versions',
        'rclone_config': None,
        'roots': ['workspace', 'documents', '.kb', 'organizer', '.agents/skills'],
        'marker': '.vault-check-test1234',
        'rclone': 'rclone',
        'max_delete': 10,
        'extra_excluded_paths': [],
        'extra_bisync_args': [],
        'launchagent_label': 'com.vault-sync.test',
        'notifier_cmd': None,
    }
    cfg.update(overrides)
    return cfg


class TestVaultSync(unittest.TestCase):
    def test_compile_rules_default_roots_and_nested_agents_skills(self):
        mod = load_vault_sync()
        with tempfile.TemporaryDirectory() as tmp:
            vault = make_vault(Path(tmp))
            settings = base_settings(vault)
            out = mod.compile_rules(vault, settings)
            lines = out.splitlines()
            self.assertIn('+ /.vault-check-test1234', lines)
            self.assertIn('+ /AGENTS.md', lines)
            self.assertIn('+ /AGENTS.md.conflict*', lines)
            for root in ['workspace', 'documents', '.kb', 'organizer', '.agents/skills']:
                self.assertIn(f'+ /{root}/**', lines)
            self.assertEqual(lines[-1], '- **')

    def test_compile_rules_symmetric_exclusion_case_insensitive_markers(self):
        mod = load_vault_sync()
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            vault = make_vault(base)
            secret_sub = vault / 'workspace' / 'secret-sub'
            secret_sub.mkdir(parents=True)
            (secret_sub / '.VLOCK-PRIVATE').write_text('{"format":"vlock-folder","version":1}\n')

            local_only = vault / 'documents' / 'local-only'
            local_only.mkdir(parents=True)
            (local_only / '.NOSYNC').write_text('')

            outside = base / 'outside.txt'
            outside.write_text('hi')
            os.symlink(outside, vault / 'workspace' / 'ext-link.txt')

            out = mod.compile_rules(vault, base_settings(vault))
            lines = out.splitlines()
            self.assertIn('- /workspace/secret-sub', lines)
            self.assertIn('- /workspace/secret-sub/', lines)
            self.assertIn('- /documents/local-only', lines)
            self.assertIn('- /documents/local-only/', lines)
            self.assertIn('- /workspace/ext-link.txt', lines)
            self.assertIn('- /workspace/ext-link.txt/', lines)

    def test_compile_rules_safety_refusals(self):
        mod = load_vault_sync()
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)

            # 1. Missing AGENTS.md
            v1 = make_vault(base / 'c1')
            (v1 / 'AGENTS.md').unlink()
            with self.assertRaises(SystemExit):
                mod.compile_rules(v1, base_settings(v1))

            # 2. Symlinked AGENTS.md
            v2 = make_vault(base / 'c2')
            (v2 / 'AGENTS.md').unlink()
            target = base / 'real-agents.md'
            target.write_text('# real\n')
            os.symlink(target, v2 / 'AGENTS.md')
            with self.assertRaises(SystemExit):
                mod.compile_rules(v2, base_settings(v2))

            # 3. Vault root marked .vlock-private or .nosync
            v3 = make_vault(base / 'c3')
            (v3 / '.vlock-private').write_text('{}')
            with self.assertRaises(SystemExit):
                mod.compile_rules(v3, base_settings(v3))

            # 4. Non "- " rule in .vaultignore
            v4 = make_vault(base / 'c4')
            (v4 / '.vaultignore').write_text('+ /everything/**\n')
            with self.assertRaises(SystemExit):
                mod.compile_rules(v4, base_settings(v4))

            # 5. Missing configured root
            v5 = make_vault(base / 'c5', roots=('workspace', 'documents', '.kb', 'organizer'))
            with self.assertRaises(SystemExit):
                mod.compile_rules(v5, base_settings(v5))

            # 6. Symlinked configured root
            v6 = make_vault(base / 'c6', roots=('workspace', 'documents', '.kb', 'organizer'))
            real_skills = base / 'real-skills'
            real_skills.mkdir()
            (v6 / '.agents').mkdir()
            os.symlink(real_skills, v6 / '.agents' / 'skills')
            with self.assertRaises(SystemExit):
                mod.compile_rules(v6, base_settings(v6))

            # 7. Wildcard char in marker-excluded dir path
            v7 = make_vault(base / 'c7')
            bad_dir = v7 / 'workspace' / 'weird*name'
            bad_dir.mkdir(parents=True)
            (bad_dir / '.nosync').write_text('')
            with self.assertRaises(SystemExit):
                mod.compile_rules(v7, base_settings(v7))

    def test_summarize_inventory_groups_nested_roots_accurately(self):
        mod = load_vault_sync()
        roots = ['workspace', 'documents', '.kb', 'organizer', '.agents/skills']
        rows = [
            {'Path': 'AGENTS.md', 'Size': 100},
            {'Path': '.agents/skills/vault-lock/SKILL.md', 'Size': 500},
            {'Path': '.agents/skills/vault-organizer/SKILL.md', 'Size': 700},
            {'Path': '.kb/notes.md', 'Size': 200},
            {'Path': 'workspace/proj-a/AGENTS.md', 'Size': 300},
            {'Path': 'organizer/tactical-goals/Task--tg_1.json', 'Size': 400},
        ]
        summary = dict((name, (count, total)) for name, count, total in mod.summarize_inventory(rows, roots))
        self.assertEqual(summary['.agents/skills'], (2, 1200))
        self.assertEqual(summary['.kb'], (1, 200))
        self.assertEqual(summary['workspace'], (1, 300))
        self.assertEqual(summary['organizer'], (1, 400))
        self.assertEqual(summary['documents'], (0, 0))
        self.assertEqual(summary['AGENTS.md'], (1, 100))

    def test_build_bisync_args_drive_vs_generic_remote(self):
        mod = load_vault_sync()
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            vault = make_vault(base)
            state_dir = base / 'state'
            state_dir.mkdir()
            settings = base_settings(vault, extra_bisync_args=['--transfers', '4'], max_delete=15)

            drive_args = mod.build_bisync_args(
                vault, state_dir, settings, remote_type='drive', baseline=True, dry=False
            )
            self.assertIn('--drive-skip-gdocs', drive_args)
            self.assertIn('--drive-skip-shortcuts', drive_args)
            self.assertIn('--drive-use-trash', drive_args)
            self.assertIn('--resync', drive_args)
            self.assertIn('--immutable', drive_args)
            self.assertIn('--transfers', drive_args)
            self.assertIn('15', drive_args)
            self.assertIn('--check-access', drive_args)
            self.assertIn('--conflict-resolve', drive_args)
            self.assertIn('none', drive_args)

            sftp_args = mod.build_bisync_args(
                vault, state_dir, settings, remote_type='sftp', baseline=False, dry=False
            )
            self.assertNotIn('--drive-skip-gdocs', sftp_args)
            self.assertNotIn('--drive-skip-shortcuts', sftp_args)
            self.assertNotIn('--drive-use-trash', sftp_args)
            self.assertNotIn('--resync', sftp_args)

    def test_rclone_env_sanitization_and_config_resolution(self):
        mod = load_vault_sync()
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            state_dir = base / 'state'
            state_dir.mkdir()
            vault = make_vault(base)

            self.assertEqual(
                mod.resolve_state_dir(cli_state_dir=str(state_dir), env={'VAULT_SYNC_STATE_DIR': '/ignored'}),
                state_dir,
            )
            self.assertEqual(
                mod.resolve_state_dir(cli_state_dir=None, env={'VAULT_SYNC_STATE_DIR': str(state_dir)}),
                state_dir,
            )
            self.assertTrue(str(mod.resolve_state_dir(cli_state_dir=None, env={}, platform='darwin')).endswith('Library/Application Support/vault-sync'))
            self.assertTrue(str(mod.resolve_state_dir(cli_state_dir=None, env={'XDG_DATA_HOME': '/tmp/xdg'}, platform='linux')).endswith('/tmp/xdg/vault-sync'))

            self.assertEqual(mod.resolve_rclone_config(state_dir, base_settings(vault)), state_dir / 'rclone.conf')
            custom_cfg = base / 'custom.conf'
            self.assertEqual(
                mod.resolve_rclone_config(state_dir, base_settings(vault, rclone_config=str(custom_cfg))),
                custom_cfg,
            )

            captured_env = {}
            def fake_run(cmd, **kwargs):
                captured_env.update(kwargs.get('env', {}))
                return mock.Mock(stdout='ok\n', returncode=0)

            with mock.patch.dict(os.environ, {'RCLONE_DELETE_EXCLUDED': 'true', 'KEEP_ME': '1'}, clear=False):
                with mock.patch.object(mod.sp, 'run', side_effect=fake_run):
                    mod.run_rclone(state_dir, base_settings(vault), 'version', capture=True)
            self.assertNotIn('RCLONE_DELETE_EXCLUDED', captured_env)
            self.assertEqual(captured_env.get('KEEP_ME'), '1')

    def test_scope_change_guard_and_isolated_dry_run(self):
        mod = load_vault_sync()
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            vault = make_vault(base)
            state_dir = base / 'state'
            state_dir.mkdir()
            settings = base_settings(vault)
            (state_dir / 'settings.json').write_text(json.dumps(settings))
            (state_dir / 'active.rules').write_text('stale rules\n')

            with self.assertRaises(SystemExit) as ctx:
                mod.execute_command('now', state_dir, vault, settings, lock_fd=None)
            self.assertIn('Scope changed', str(ctx.exception))

            # Matching active.rules -> dry-run copies bisync/ to scratch without mutating live workdir
            current = mod.compile_rules(vault, settings)
            (state_dir / 'active.rules').write_text(current)
            live_bisync = state_dir / 'bisync'
            live_bisync.mkdir()
            (live_bisync / 'sentinel.lst').write_text('live')

            seen_workdirs = []
            def fake_run(cmd, **kwargs):
                if 'config' in cmd and 'dump' in cmd:
                    return mock.Mock(stdout=json.dumps({'vaultdrive': {'type': 'sftp'}}), returncode=0)
                if '--workdir' in cmd:
                    wd = Path(cmd[cmd.index('--workdir') + 1])
                    seen_workdirs.append(wd)
                    self.assertTrue((wd / 'sentinel.lst').is_file())
                    (wd / 'mutated.tmp').write_text('scratch-only')
                return mock.Mock(stdout='', returncode=0)

            with mock.patch.object(mod.sp, 'run', side_effect=fake_run):
                mod.execute_command('dry-run', state_dir, vault, settings, lock_fd=None)

            self.assertEqual(len(seen_workdirs), 1)
            self.assertNotEqual(seen_workdirs[0], live_bisync)
            self.assertFalse((live_bisync / 'mutated.tmp').exists())

    def test_start_does_not_enable_schedule_and_non_macos_enable_fails_gracefully(self):
        mod = load_vault_sync()
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            vault = make_vault(base)
            state_dir = base / 'state'
            state_dir.mkdir()
            settings = base_settings(vault)
            (state_dir / 'rclone.conf').write_text('[vaultdrive]\ntype = sftp\n')

            def fake_run(cmd, **kwargs):
                self.assertNotEqual(cmd[0], 'launchctl', 'start must NOT invoke launchctl')
                if 'lsjson' in cmd:
                    return mock.Mock(stdout=json.dumps([{'Path': 'AGENTS.md', 'Size': 10}]), returncode=0)
                if 'listremotes' in cmd:
                    return mock.Mock(stdout='vaultdrive:\n', returncode=0)
                if 'lsf' in cmd:
                    return mock.Mock(stdout='', returncode=0)
                if 'config' in cmd and 'dump' in cmd:
                    return mock.Mock(stdout=json.dumps({'vaultdrive': {'type': 'sftp'}}), returncode=0)
                return mock.Mock(stdout='', returncode=0)

            with mock.patch.object(mod.sp, 'run', side_effect=fake_run):
                with mock.patch.object(mod, 'confirm', return_value=None):
                    mod.execute_command('start', state_dir, vault, settings, lock_fd=None)

            self.assertTrue((state_dir / 'active.rules').is_file())

            with mock.patch.object(mod.sys, 'platform', 'linux'):
                with self.assertRaises(SystemExit) as ctx:
                    mod.schedule_launchagent(state_dir, settings, enable=True)
                self.assertIn('macOS', str(ctx.exception))

    def test_optional_notifier_cmd(self):
        mod = load_vault_sync()
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            state_dir = base / 'state'
            state_dir.mkdir()
            vault = make_vault(base)

            # None degrades cleanly
            self.assertEqual(mod.notification_status(base_settings(vault, notifier_cmd=None)), 'disabled')
            self.assertFalse(mod.notify(state_dir, base_settings(vault, notifier_cmd=None), 'failure', 'T', 'M'))

            # Executable script invoked with --status and <kind> <title> <message>
            log_file = base / 'notify.log'
            script = base / 'mock-notify.py'
            script.write_text(
                f'#!{sys.executable}\n'
                'import sys, pathlib\n'
                f'log = pathlib.Path({str(log_file)!r})\n'
                'if sys.argv[1:] == ["--status"]:\n'
                '    print("authorized")\n'
                'else:\n'
                '    log.write_text("|".join(sys.argv[1:]))\n'
            )
            script.chmod(script.stat().st_mode | stat.S_IXUSR)

            settings = base_settings(vault, notifier_cmd=str(script))
            self.assertEqual(mod.notification_status(settings), 'authorized')
            self.assertTrue(mod.notify(state_dir, settings, 'conflict', 'Conflicting edits', 'Conflict copies: 2.'))
            self.assertEqual(log_file.read_text(), 'conflict|Conflicting edits|Conflict copies: 2.')

    def test_compile_rules_excludes_nested_root_when_ancestor_marked_private(self):
        mod = load_vault_sync()
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            vault = make_vault(base)
            (vault / '.agents' / '.VLOCK-PRIVATE').write_text('{"format":"vlock-folder","version":1}\n')
            out = mod.compile_rules(vault, base_settings(vault))
            lines = out.splitlines()
            self.assertIn('- /.agents/skills', lines)
            self.assertIn('- /.agents/skills/', lines)
            self.assertLess(lines.index('- /.agents/skills/'), lines.index('+ /.agents/skills/**'))

    def test_run_cli_paused_now_does_not_fire_alert_or_overwrite_last_attempt(self):
        mod = load_vault_sync()
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            vault = make_vault(base)
            state_dir = base / 'state'
            state_dir.mkdir()
            log_file = base / 'notify.log'
            script = base / 'mock-notify.py'
            script.write_text(
                f'#!{sys.executable}\n'
                'import sys, pathlib\n'
                f'pathlib.Path({str(log_file)!r}).write_text("|".join(sys.argv[1:]))\n'
            )
            script.chmod(script.stat().st_mode | stat.S_IXUSR)

            settings = base_settings(vault, notifier_cmd=str(script))
            (state_dir / 'settings.json').write_text(json.dumps(settings))
            (state_dir / 'active.rules').write_text(mod.compile_rules(vault, settings))
            (state_dir / 'paused').touch()
            (state_dir / 'last-attempt').write_text('previous OK')

            with self.assertRaises(SystemExit) as ctx:
                mod.run_cli(['--state-dir', str(state_dir), 'now'])
            self.assertIn('Paused', str(ctx.exception))
            self.assertFalse(log_file.exists(), 'Paused now must NOT fire failure notification')
            self.assertFalse((state_dir / 'alerts.json').exists(), 'Paused now must NOT record failure alert')
            self.assertEqual((state_dir / 'last-attempt').read_text(), 'previous OK')

    def test_detect_remote_type_fails_closed_on_rclone_error(self):
        mod = load_vault_sync()
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            vault = make_vault(base)
            state_dir = base / 'state'
            state_dir.mkdir()
            settings = base_settings(vault)
            with mock.patch.object(mod, 'run_rclone', side_effect=mod.sp.CalledProcessError(1, ['rclone'])):
                with self.assertRaises(SystemExit) as ctx:
                    mod.detect_remote_type(state_dir, settings)
            self.assertIn('remote type', str(ctx.exception).lower())

    def test_launchagent_template_and_skill_document_rclone_path_for_launchd(self):
        plist_raw = (ASSETS_DIR / 'launchagent.plist.template').read_text(encoding='utf-8')
        rendered = (
            plist_raw
            .replace('__LABEL__', 'com.vault-sync.test')
            .replace('__PYTHON__', '/usr/bin/python3')
            .replace('__SCRIPT__', '/usr/local/bin/vault-sync')
            .replace('__STATE_DIR__', '/tmp/vault-sync')
        )
        parsed_plist = plistlib.loads(rendered.encode('utf-8'))
        env_vars = parsed_plist.get('EnvironmentVariables', {})
        self.assertIn('/opt/homebrew/bin', env_vars.get('PATH', ''))
        self.assertIn('/usr/local/bin', env_vars.get('PATH', ''))

        skill_md = (REPO_ROOT / 'skills' / 'vault-remote-sync' / 'SKILL.md').read_text(encoding='utf-8')
        self.assertIn('which rclone', skill_md)

    def test_asset_templates_valid_and_harness_free(self):
        settings_example = json.loads((ASSETS_DIR / 'settings.example.json').read_text(encoding='utf-8'))
        for key in [
            'vault', 'remote', 'remote_path', 'backup_path', 'rclone_config',
            'roots', 'marker', 'rclone', 'max_delete', 'extra_excluded_paths',
            'extra_bisync_args', 'launchagent_label', 'notifier_cmd',
        ]:
            self.assertIn(key, settings_example)
        self.assertIn('organizer', settings_example['roots'])
        self.assertNotIn('planner', settings_example['roots'])

        ignore_text = (ASSETS_DIR / 'vaultignore.template').read_text(encoding='utf-8')
        active_lines = [
            line.strip() for line in ignore_text.splitlines()
            if line.strip() and not line.lstrip().startswith('#')
        ]
        self.assertTrue(len(active_lines) > 0)
        self.assertTrue(all(line.startswith('- ') for line in active_lines))
        self.assertIn('- *.vlock*', active_lines)
        self.assertIn('- .vlock-private', active_lines)
        self.assertIn('- .vlock-vault*', active_lines)

        plist_raw = (ASSETS_DIR / 'launchagent.plist.template').read_text(encoding='utf-8')
        rendered = (
            plist_raw
            .replace('__LABEL__', 'com.vault-sync.test')
            .replace('__PYTHON__', '/usr/bin/python3')
            .replace('__SCRIPT__', '/usr/local/bin/vault-sync')
            .replace('__STATE_DIR__', '/tmp/vault-sync')
        )
        parsed_plist = plistlib.loads(rendered.encode('utf-8'))
        self.assertEqual(parsed_plist['Label'], 'com.vault-sync.test')
        self.assertEqual(parsed_plist['StartInterval'], 300)


if __name__ == '__main__':
    unittest.main()
