from threading import Timer
import json, subprocess, re, tempfile

def codex_models():
    requests = [('initialize', {'clientInfo':{'name':'debate','version':'1'}}), ('model/list',{})]
    payload = ''.join(json.dumps(dict(id=i,method=m,params=p))+'\n' for i,(m,p) in enumerate(requests))
    with tempfile.TemporaryDirectory() as cwd, subprocess.Popen(
        ['codex','app-server'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,text=True,cwd=cwd) as proc:
        timer = Timer(25, proc.kill)
        timer.start()
        try:
            proc.stdin.write(payload)
            proc.stdin.flush()
            for line in proc.stdout:
                x=json.loads(line)
                if x.get('id')==1:
                    return x['result']['data']
        finally:
            timer.cancel()
            proc.kill()

    raise RuntimeError("Codex model/list failed or timed out")

def select_gpt():
    matches = [m for m in codex_models() if 'most capable' in m['description'].lower()
               and m['id'].startswith('gpt-') and not m.get('hidden')]
    if len(matches)!=1:
        raise ValueError('Codexの最上位を特定できません')
    return matches[0]["id"]

def select_gemini():
    from subscription import AGY, check_login, quota_env
    check_login()
    with tempfile.TemporaryDirectory() as cwd:
        listing=subprocess.check_output(AGY+['models'],cwd=cwd,text=True,env=quota_env(),timeout=45)
    versions=re.findall(r'^gemini-([0-9.]+)-carbon-medium\s',listing,re.M)
    if not versions:
        raise SystemExit('Carbon Medium がありません。API代替なし。')
    version=max(versions,key=lambda v: tuple(map(int,v.split('.'))))
    return f'gemini-{version}-carbon-medium'
