#!/usr/bin/env python3
"""Public aggregate charts and cover. No private cases or logs."""
from pathlib import Path
import html,json,subprocess,tempfile
ROOT=Path(__file__).resolve().parent;DATA=json.loads((ROOT/'aggregate-metrics.json').read_text())
N='#142D46';M='#52657A';B='#295FE2';T='#008A73';O='#C45018';L='#E6EDF5';W='#FFFFFF';BG='#F7F9FC'
def text(x,y,v,size=25,fill=N,weight=400,anchor='start'):
 return f'<text x="{x}" y="{y}" font-family="Arial,sans-serif" font-size="{size}" fill="{fill}" font-weight="{weight}" text-anchor="{anchor}">{html.escape(str(v))}</text>'
def rect(x,y,w,h,color,r=0,stroke=None):
 extra=f' stroke="{stroke}" stroke-width="2"' if stroke else ''
 return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{color}"{extra}/>'
def render(name,h,parts):
 doc=f'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="{h}" viewBox="0 0 1200 {h}">'+rect(0,0,1200,h,W)+''.join(parts)+'</svg>'
 with tempfile.TemporaryDirectory() as tmp:
  q=Path(tmp)/'chart.svg';q.write_text(doc);subprocess.run(['rsvg-convert','--format=png','--output',str(ROOT/name),str(q)],check=True)

def comparison():
 rows=[('Glimmer GGUF',DATA['glimmer']['primary'],T),('Sol High',DATA['sol_high']['primary'],B)]
 assert all(r['total']==24 and r['controls_passed']==14 for _,r,_ in rows)
 a=[text(56,64,'Independent held-out feature cases',39,weight=700),text(56,103,'Same frozen task · 24 equally weighted cases · 14 controls excluded from score',23,M)]
 for i,(name,r,col) in enumerate(rows):
  y=170+i*175;passed=r['passed'];total=r['total'];x0=380;width=610;sz=width*passed/total
  a += [text(56,y+24,name,30,weight=700),text(56,y+60,'Controls 14/14 passed',20,M),rect(x0,y,width,62,L,8),rect(x0,y,sz,62,col,8),text(x0+sz/2,y+41,f'{passed}/{total}',28,W,700,'middle'),text(1142,y+40,f'{r["score"]:.2f}',32,N,700,'end')]
  if passed<total:a += [rect(x0+sz,y,width-sz,62,O,0),text(x0+sz+(width-sz)/2,y+40,total-passed,21,W,700,'middle')]
  a += [text(x0,y+100,'Feature cases passed',20,M)]
 a += [rect(56,530,1088,70,'#EBF6F6',12),text(80,571,'8.33-point task gap · different agent workflows; not a universal IQ score',24,N,700)]
 render('heldout-comparison.png',635,a)

def progress():
 rows=[r for r in DATA['glimmer']['progression'] if r['stage'] in ('S4 attempt1','S4 attempt2','S4 qualified')]
 assert [r['passed'] for r in rows]==[22,24,25]
 a=[text(56,62,'Glimmer public acceptance · S4',39,weight=700),text(56,102,'Fixed cumulative 25-case gate · feedback and regression checks',23,M)]
 labels=['Initial S4','After feedback','After S3 regression repair']
 for i,(r,name) in enumerate(zip(rows,labels)):
  y=166+i*110;x0=400;width=592;good=r['passed']/25*width
  a += [text(56,y+37,name,25,weight=700),rect(x0,y,width,54,L,7),rect(x0,y,good,54,T,7),text(x0+good/2,y+35,f'{r["passed"]} passed',25,W,700,'middle'),text(1142,y+35,f'{r["passed"]}/25',26,N,700,'end')]
  if r['passed']<25:a += [rect(x0+good,y,width-good,54,O,0),text(x0+good+(width-good)/2,y+34,25-r['passed'],20,W,700,'middle')]
 a += [rect(56,515,1088,74,'#EAF4FF',10),text(80,555,'Final S5: 25/25 public + 2,011/2,011 regression tests',26,N,700)]
 render('public-progression.png',620,a)

def cover():
 gl=DATA['glimmer']['primary'];sol=DATA['sol_high']['primary']
 a=[rect(0,0,30,800,B),rect(56,40,1088,720,BG,24),text(92,132,'LOCAL LLM BENCHMARK · BONUS 05',33,B,700),text(92,246,'How close can',78,N,700),text(92,340,'a 30B model get?',78,N,700),text(96,397,'Real Rust project · frozen held-out evaluation',31,M)]
 cells=[('GLIMMER',f'{gl["score"]:.2f}',T,'22/24 feature cases'),('SOL HIGH',f'{sol["score"]:.0f}',B,'24/24 feature cases'),('LOCAL GATE','2,011/2,011',N,'regression tests passed')]
 for i,(label,value,col,caption) in enumerate(cells):
  x=94+i*342;a += [rect(x,475,320,170,W,16,L),text(x+160,515,label,23,col,700,'middle'),text(x+160,582,value,48 if i<2 else 34,col,700,'middle'),text(x+160,620,caption,20,M,400,'middle')]
 a += [text(600,716,'Same task · different agent workflows · task-specific scores',25,M,700,'middle')]
 render('cover.png',800,a)
comparison();progress();cover()
