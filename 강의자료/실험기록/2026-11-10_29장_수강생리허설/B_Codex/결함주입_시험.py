from pathlib import Path
import shutil,tempfile,subprocess,sys,json
r=Path(__file__).resolve().parent;src=r/'변경후'
mutants={'Codex 수정본':None,
         '기관별 비율 단순평균 사용':('rate = 100 * numerator / denominator','rate = sum(100 * number(row, "numerator") / number(row, "denominator") for row in rows) / len(rows)'),
         '합계 행까지 중복 합산':('rows = [group[c] for c in clinics]','rows = [group[c] for c in clinics] + [total]')}
results=[]
for name,pair in mutants.items():
 with tempfile.TemporaryDirectory() as tmp:
  w=Path(tmp)/'test';shutil.copytree(src,w,ignore=shutil.ignore_patterns('__pycache__'));code=w/'checks/consistency.py'
  if pair:
   s=code.read_text();assert s.count(pair[0])==1
   code.write_text(s.replace(*pair))
  q=subprocess.run([sys.executable,'-B','checks/test_consistency.py','-v'],cwd=w,capture_output=True,text=True)
  results.append({'version':name,'change':pair,'exit_code':q.returncode,'stdout':q.stdout.replace(str(w),'[시험 사본]'),'stderr':q.stderr.replace(str(w),'[시험 사본]')})
  print(name,q.returncode, q.stderr.splitlines()[-1])
if len(sys.argv) > 1:
 Path(sys.argv[1]).write_text(json.dumps(results,ensure_ascii=False,indent=2)+'\n')
assert [x['exit_code'] for x in results]==[0,1,1]
