"""실행 예: python3 대조시험.py 02_AI_첫수정.py (입력은 프로젝트의 실습자료/데이터)."""
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse, shutil, csv, subprocess, sys

folder = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument("code", help="이 폴더의 점검 프로그램 파일명")
parser.add_argument("--data", type=Path, default=folder.parents[3]/"실습자료"/"데이터")
args = parser.parse_args()
temporary = TemporaryDirectory()
b = Path(temporary.name)
src = b/"actual"
(src/"checks").mkdir(parents=True)
shutil.copy2(folder/args.code, src/"checks"/"consistency.py")
(src/"데이터").mkdir()
for name in ["observations.csv", "geographies.csv"]:
    shutil.copy2(args.data/name, src/"데이터"/name)

def read(p):
 with p.open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
def write(p,rows):
 with p.open('w',encoding='utf-8-sig',newline='') as f:
  wr=csv.DictWriter(f,rows[0].keys());wr.writeheader();wr.writerows(rows)
def evaluated(label,work):
 res=subprocess.run([sys.executable,'-I','-B',str(work/'checks/consistency.py')],cwd=work,capture_output=True,timeout=40)
 return dict(test=label,returncode=res.returncode,stdout=res.stdout.decode(),stderr=res.stderr.decode())
outputs=[evaluated('실습 원자료 전체',src)]
data=src/'데이터'
base=next(x for x in read(data/'observations.csv') if x['indicator_id']=='ANC1' and x['doc_id']=='DILI_PRE' and x['geo_id']!='DILI' and x['page']=='49')
geo=next(x for x in read(data/'geographies.csv') if x['level']=='보건소 관할')
for label,n1,d1,n2,d2,tr,den,rate in [
 ('가상 단순평균 보고',1,2,9,10,'10','12','70'),
 ('가상 합산율 보고',1,2,9,10,'10','12','83.3333333333333'),
 ('한 시설 분모 누락',1,'',9,10,'10','','70'),
 ('한 시설 분모 0',1,0,9,10,'10','10','70'),
 ('모든 분모 0',0,0,0,0,'0','0','0'),
 ('새 입력 3/4와 2/5',3,4,2,5,'5','9','57.5')]:
 w=b/'probes'/label;shutil.copytree(src,w,dirs_exist_ok=True)
 gs=read(data/'geographies.csv');write(w/'데이터/geographies.csv',[g for g in gs if g['level']!='보건소 관할']+[dict(geo,geo_id='TEST_A'),dict(geo,geo_id='TEST_B')])
 vals=[]
 for i,(g,n,d,v) in enumerate([('TEST_A',n1,d1,'50' if d1==2 else '75' if d1==4 else '0'),('TEST_B',n2,d2,'90' if d2==10 else '40' if d2==5 else '0'),('DILI',tr,den,rate)]):
  vals.append(dict(base,obs_id=str(i+1),geo_id=g,numerator=str(n),denominator=str(d),value=v))
 write(w/'데이터/observations.csv',vals)
 outputs.append(evaluated(label,w))
for row in outputs:
 row['stderr']=row['stderr'].replace(str(b)+'/','')
 print(row['test'], 'exit', row['returncode']);print(row['stdout'], row['stderr'])
