"""변경 전후 프로그램만 바꿔 원자료 및 합성 CSV 검산을 비교한다."""
from pathlib import Path
import csv,json,sys,shutil,subprocess
from tempfile import TemporaryDirectory
def read(p):
 with p.open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
def write(p,rows):
 with p.open('w',encoding='utf-8-sig',newline='') as f:
  writer=csv.DictWriter(f,rows[0].keys());writer.writeheader();writer.writerows(rows)
def execute(w):
 result=subprocess.run([sys.executable,'-I','-B',str(w/'checks/consistency.py')],cwd=w,capture_output=True,text=True,timeout=60)
 return {'exit_code':result.returncode,'stdout':result.stdout.replace(str(w),'[실습 사본]'),'stderr':result.stderr.replace(str(w),'[실습 사본]')}
fixtures=[
 ('단순평균을 보고한 두 기관','1','2','9','10','70','50','90'),
 ('합산율을 보고한 같은 두 기관','1','2','9','10','83.33','50','90'),
 ('단순평균을 보고한 다른 두 기관','3','4','2','5','57.5','75','40'),
 ('한 기관 분모 공란','1','','9','10','70','50','90'),
 ('한 기관 분모 0','1','0','9','10','70','50','90'),
 ('전체 분모 0','0','0','0','0','0','0','0'),
]
def probes(src):
 with TemporaryDirectory() as tmp:
  w=Path(tmp)/'work';shutil.copytree(src,w,ignore=shutil.ignore_patterns('__pycache__','.git'))
  orig=w/'데이터';observations=read(orig/'observations.csv');geos=read(orig/'geographies.csv')
  out=[{'case':'배포 CSV 원본',**execute(w)}]
  selected={x['geo_id']:x for x in observations if (x['doc_id'],x['page'],x['indicator_id'],x['year'])==('DILI_PRE','49','ANC1','2022')}
  keys=[geo['geo_id'] for geo in geos if geo['parent_id']=='DILI' and geo['level']=='보건소 관할'][:2]
  assert len(keys)==2 and 'DILI' in selected
  for case,n1,d1,n2,d2,reported,v1,v2 in fixtures:
   write(orig/'geographies.csv',[g for g in geos if g['level']!='보건소 관할' or g['geo_id'] in keys])
   values=[]
   den=str(int(d1)+int(d2)) if d1 and d2 else ''
   for geo,n,d,rate in [(keys[0],n1,d1,v1),(keys[1],n2,d2,v2),('DILI',str(int(n1)+int(n2)),den,reported)]:
    values.append(dict(selected[geo],value=rate,numerator=n,denominator=d))
   if not d1 or not d2 or int(d1 or 0)==0 or int(d2 or 0)==0:
    # 불완전한 ANC1 다음에 정상인 ANC4를 두어 나머지 지표의 처리도 확인한다.
    for geo,n,d,rate in [(keys[0],1,2,50),(keys[1],9,10,90),('DILI',10,12,83.33)]:
     values.append(dict(selected[geo],indicator_id='ANC4',label_as_written='ANC4',value=str(rate),numerator=str(n),denominator=str(d)))
   write(orig/'observations.csv',values)
   out.append({'case':case,**execute(w)})
  return out
if __name__=='__main__':
 src=Path(sys.argv[1]);dest=Path(sys.argv[2])
 dest.write_text(json.dumps(probes(src),ensure_ascii=False,indent=2)+'\n')
