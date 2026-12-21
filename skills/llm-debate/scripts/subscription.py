"""Run Antigravity with Google account quota only."""
import os
import subprocess

AGY = ['agy', '--settings', '{"useG1Credits":false}']

def quota_env():
    return {k:v for k,v in os.environ.items()
            if not k.startswith(('GEMINI_', 'GOOGLE_', 'ANTIGRAVITY_', 'AGY_', 'VERTEX_'))
            and not k.endswith('_API_KEY')}

def check_login():
    result = subprocess.run(['agy','login','--status'], env=quota_env(),
                            capture_output=True,timeout=20)
    if result.returncode:
        raise SystemExit('Antigravity 未認証。agy login で アカウントにログインしてください。API代替なし。')
