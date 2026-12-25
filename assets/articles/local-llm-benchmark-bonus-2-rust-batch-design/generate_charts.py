#!/usr/bin/env python3
from pathlib import Path
from html import escape
import json
root=Path(__file__).resolve().parent;fig=root
D=json.loads((root/'aggregate-metrics.json').read_text())
navy='#18273A'; blue='#205AA7'; orange='#B64A05'; pale='#EEF2F6'; muted='#44556B'; border='#CFD7E2'
cols=[blue,blue,blue,orange]
trials=D['gguf_trials']+[D['sol_single']]
class Chart:
 def __init__(self,w,h,title,subtitle,desc):
  self.parts=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img"><title>{escape(title)}</title><desc>{escape(desc)}</desc>',
   '<defs><pattern id="blocked" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="12" height="12" fill="#F4F6F8"/><line x1="0" y1="0" x2="0" y2="12" stroke="#C8D1DB" stroke-width="3"/></pattern></defs>']
  self.rect(0,0,w,h,'#FFFFFF');self.text(44,55,title,34,navy,700);self.text(44,94,subtitle,20,muted)
 def text(self,x,y,t,size=24,fill=navy,weight=400,anchor='start'):
  self.parts.append(f'<text x="{x}" y="{y}" font-family="Arial, sans-serif" font-size="{size}" font-weight="{weight}" fill="{fill}" text-anchor="{anchor}">{escape(str(t))}</text>')
 def rect(self,x,y,w,h,fill,stroke=None,rx=0):
  self.parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}"'+(f' stroke="{stroke}" stroke-width="1.5"' if stroke else '')+'/>')
 def line(self,x1,y1,x2,y2,stroke=border,width=1):
  self.parts.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{stroke}" stroke-width="{width}"/>')
 def circle(self,x,y,r,fill):
  self.parts.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}"/>')
 def save(self,name):
  (fig/name).write_text('\n'.join(self.parts+['</svg>'])+'\n',encoding='utf-8')
cats=[('design','Design'),('correctness','Correctness'),('code','Code quality'),('tests','Tests'),('documentation','Documentation')]
c=Chart(1320,814,'Rust batch design: all three GGUF trials vs Sol',
 'Same frozen task  |  In-house AI rubric, 100 points  |  Unmodified source',
 'Glimmer three completed trials scored 60, 64, 56; mean 60, sample SD 4. Sol single answer scored 97. Each criterion bar uses own maximum.')
for i,r in enumerate(trials):
 x=44+i*310; col=cols[i];label=f"Glimmer {r['trial']}" if i<3 else "Sol S1 (one)"
 c.rect(x,120,292,105,'#F5F8FC',border,10);c.rect(x,120,7,105,col,rx=3)
 c.text(x+19,156,label,22,col,700);c.text(x+19,205,f"{r['total']}/100",38,navy,700)
c.text(44,268,'GGUF mean 60  •  median 60  •  min–max 56–64  •  sample SD 4  •  n=3',23,blue,700)
c.text(1245,268,'Sol n=1',22,orange,700,'end')
xs=[318,564,810,1056]
for x,r,col in zip(xs,trials,cols):c.text(x,312,r['trial'],23,col,700)
for k,(key,label) in enumerate(cats):
 y=334+k*80;mx=D['rubric_max'][key]
 c.text(44,y+24,label,23,navy,700);c.text(44,y+51,f'Max {mx} points',17,muted)
 for x,r,col in zip(xs,trials,cols):
  val=r['scores'][key];c.rect(x,y,208,26,pale,rx=5);c.rect(x,y,208*val/mx,26,col,rx=5);c.text(x,y+51,f'{val}/{mx}',22,col,700)
 if k<4:c.line(44,y+70,1276,y+70)
c.text(44,781,'Bars use each criterion’s maximum. All completed trials are shown; this is not a leaderboard or capability ratio.',20,muted)
c.save('rubric-scores.svg')

c=Chart(1320,755,'All three GGUF attempts stopped at compilation',
 'Exact-source M1 / compile pass: Glimmer 0 of 3 completed responses  |  Sol 1 of 1',
 'GGUF G1 0/17 submitted executed, G2 0/18 integration and 0/1 authored doc test executed, G3 0/16 submitted executed; 0/9 independent executed for each. Sol 8/8 and 9/9 passed; example passed.')
xs=[355,590,825,1060]
for i,(x,r) in enumerate(zip(xs,trials)):
 col=cols[i];c.text(x,151,f'GGUF {r["trial"]}' if i<3 else 'Sol S1',24,col,700)
 c.text(x,183,'FAIL – compile' if i<3 else 'PASS',22,navy,700)
cases=[
 ('Submitted tests',[('0 / 17 integration','Not executed'),('0 / 18 integration','+ 0 / 1 doc test'),('0 / 16 integration','Not executed'),('8 / 8 passed','Executed')]),
 ('Independent tests',[('0 / 9 executed','Build blocked')]*3+[('9 / 9 passed','Executed')]),
 ('Restart demo',[('Build blocked','Not executed')]*3+[('Passed','Executed')])]
for row,(name,labels) in enumerate(cases):
 y=219+row*135;c.text(44,y+43,name,25,navy,700)
 for i,(x,(a,b)) in enumerate(zip(xs,labels)):
  c.rect(x,y,215,108,'url(#blocked)' if i<3 else '#FFF5EB',border if i<3 else '#E6C8AF',8)
  c.text(x+10,y+42,a,19,navy if i<3 else orange,700)
  c.text(x+10,y+76,b,18,muted)
c.rect(44,630,1232,90,'#F2F5F9',border,8)
c.text(61,666,'G1: E0207 / E0596    •    G2: E0308    •    G3: E0392 (twice) / E0615',22,navy,700)
c.text(61,697,'Zero GGUF tests ran. A library compilation block is not an executed test failure.',21,muted)
c.save('execution-evidence.svg')

# Observational client timeline, no isolated reasoning interval, no Sol speed.
c=Chart(1320,770,'Glimmer: three observed request timelines',
 'Client monotonic time in seconds  |  Blue = after first visible answer  |  No Sol telemetry',
 'G1 1049.397s, first visible 698.191s, G2 1511.244s, first visible 1004.079s, model load 31.53s; G3 1231.532s first visible 813.007s with 544 cached prompt tokens. First streaming delta observed 3.365,34.782,0.458 respectively.')
x0=198;width=1045;scale=width/1600
for k in range(0,1601,400):
 x=x0+k*scale;c.line(x,145,x,565,'#DCE2E9',1);c.text(x,136,str(k),18,muted,400,'middle')
for i,r in enumerate(D['gguf_trials']):
 y=188+i*146;st=r['generation']['status'];u=r['generation']['usage'];dt=st['elapsed_s'];vis=st['first_observed_answer_delta_s'];first=st['first_observed_delta_s']
 vx=x0+vis*scale;end=x0+dt*scale
 c.text(44,y+17,r['trial'],30,blue,700)
 c.text(44,y+47,f'{u["generation_tokens_per_second"]:.2f} tok/s',19,muted,700)
 c.rect(x0,y,vis*scale,43,'#DCE7F6',rx=3);c.rect(vx,y,(dt-vis)*scale,43,blue,rx=3)
 c.line(vx,y-11,vx,y+51,navy,2); c.circle(vx,y,4,navy); c.line(end,y-6,end,y+49,navy,2)
 c.text(vx,y-15,f'First visible {vis:.1f}s',19,blue,700,'middle')
 c.text(end,y+74,f'{dt:.1f}s total',20,navy,700,'end')
 c.line(x0+first*scale,y-2,x0+first*scale,y+47,navy,2)
 note=(f'First stream {first:.3f}s  •  cached prompt {u["prompt_tokens_details"]["cached_tokens"]}/570' + ('  •  reported load 31.53s' if i==1 else ''))
 c.text(x0,y+107,note,18,muted)
c.rect(44,625,1232,100,'#F5F8FC',border,10)
c.text(61,664,'Mean elapsed 1,264.1s; range 1,049.4–1,511.2s. Generation speed 37.87–38.18 tok/s.',23,navy,700)
c.text(61,699,'Load/cache differ; descriptive observations only. Pre-visible time is not isolated reasoning time.',20,muted)
c.save('gguf-request-timeline.svg')
