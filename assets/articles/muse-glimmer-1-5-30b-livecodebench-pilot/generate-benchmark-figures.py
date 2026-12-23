#!/usr/bin/env python3
"""Generate deterministic, inert SVG benchmark figures from two signed JSON receipts."""
import argparse
import hashlib
import html
import json
import math
import pathlib
import statistics

P = {'bg':'#ffffff','fg':'#18313b','muted':'#4d6670','grid':'#cedade',
     'teal':'#006b61','blue':'#285ea8','violet':'#6b4592','amber':'#8a4b08','orange':'#a3430b','haiku':'#963b4d','slate':'#536272',
     'passbg':'#e7f6f2','tolbg':'#fff1cf','nocodebg':'#edf1f3'}
MODELS = ['Muse-Glimmer-1.5-30B-INT4-Q4_K','Muse-Glimmer-1.5-30B-QAD-INT4-MLX-4bit','gpt-6-luna','gpt-6.1-terra']
LABELS = dict(zip(MODELS,['GGUF xhigh','QAD xhigh','Luna max','Terra medium']))
COLORS = dict(zip(MODELS,[P['teal'],P['orange'],P['violet'],P['blue']]))
EXPECTED = {'reproduction-receipt.json':'65f5ff1cb368e9f961fba3e236e07af263edf5c705fa2a4376771746842f0447',
            'frontier-original10-comparison-receipt.json':'2fc9740ad035f5ce318d8597f928aa5fe2e01ce514f03689d633bcd645727d92'}

def read(receipts, name):
    raw=(receipts/name).read_bytes()
    if hashlib.sha256(raw).hexdigest()!=EXPECTED[name]:
        raise ValueError('Receipt SHA-256 mismatch: '+name)
    return json.loads(raw)

def esc(v):
    return html.escape(str(v), quote=True)

def attrs(**kv):
    return ' '.join(f'{k.replace("_","-")}="{esc(v)}"' for k,v in kv.items())

class Figure:
    def __init__(self,w,h,title,description,tag):
        self.w,self.h=w,h
        self.buf=[f'<svg xmlns="http://www.w3.org/2000/svg" {attrs(width=w,height=h,viewBox=f"0 0 {w} {h}",role="img",aria_labelledby="figure-title figure-description")}>',
                  f'<title id="figure-title">{esc(title)}</title>',
                  f'<desc id="figure-description">{esc(description)}</desc>']
        self.rect(1,1,w-2,h-2,P['bg'],stroke=P['grid'],rx=12)
        self.text(28,30,tag,16,P['muted'],weight=600)
        self.text(28,70,title,28,P['fg'],weight=700)
        self.line(28,86,w-28,86,P['grid'])
    def text(self,x,y,s,size=18,color=None,anchor='start',weight=400,mono=False):
        a=attrs(x=x,y=y,fill=color or P['fg'],font_size=size,font_family='monospace' if mono else 'Arial, Helvetica, sans-serif',text_anchor=anchor,font_weight=weight)
        self.buf.append(f'<text {a}>{esc(s)}</text>')
    def rect(self,x,y,w,h,fill,stroke=None,rx=0):
        kv=dict(x=x,y=y,width=w,height=h,fill=fill,rx=rx)
        if stroke:kv.update(stroke=stroke,stroke_width=1.5)
        self.buf.append(f'<rect {attrs(**kv)}/>')
    def line(self,x1,y1,x2,y2,stroke,width=1,dash=None):
        kw=dict(x1=x1,y1=y1,x2=x2,y2=y2,stroke=stroke,stroke_width=width)
        if dash:kw['stroke_dasharray']=dash
        self.buf.append(f'<line {attrs(**kw)}/>')
    def dot(self,x,y,color,r=5,square=False):
        if square:self.rect(x-r,y-r,2*r,2*r,color,rx=1)
        else:self.buf.append(f'<circle {attrs(cx=x,cy=y,r=r,fill=color)}/>')
    def save(self,out,name):
        (out/name).write_text('\n'.join(self.buf+['</svg>'])+'\n',encoding='utf-8')

def fixed_data(n):
    rows={(r['id'],r['model']):r for r in n['cases']}
    ids=[r['id'] for r in n['tasks']]
    assert len(ids)==10 and len(rows)==40 and set(m for _,m in rows)==set(MODELS)
    ordered=sorted(ids,key=lambda q:({'easy':0,'medium':1,'hard':2}[rows[q,MODELS[0]]['difficulty']],ids.index(q)))
    return rows,ids,ordered

def outcome(r):
    if r['strict']['result']=='PASS':return ('PASS',P['passbg'],P['teal'])
    if r['contest_tolerance_diagnostic'] and r['contest_tolerance_diagnostic']['result']=='PASS':
        assert r['id']=='abc392_d'
        return ('TOL',P['tolbg'],P['amber'])
    if r['strict']['result']=='no_fenced_code':
        assert r['id']=='abc389_g' and r['model']==MODELS[-1] and r['strict']['tests_executed']==0
        return ('NO CODE',P['nocodebg'],P['muted'])
    raise ValueError('unexpected disposition')

def outcome_matrix(n,out):
    rows,ids,ordered=fixed_data(n)
    f=Figure(900,725,'Same ten problems, four configurations',
       'Rows show all ten selected AtCoder problems, grouped by difficulty; cells use PASS, tolerance-only, or no code. Strict scores 9, 9, 9, 8 out of ten; separate contest-aware scores 10, 10, 10, 9 out of ten.','LCB V6  /  ORIGINAL 10  /  EXACT STORED RESULTS')
    f.text(30,117,'Identical public problem text; native task transport differs.',17,P['muted'])
    xs=[340,486,632,778]
    for x,m in zip(xs,MODELS):
        f.text(x,152,LABELS[m],17,COLORS[m],anchor='middle',weight=700)
        f.rect(x-62,157,124,3,COLORS[m],rx=1)
    f.text(32,151,'DIFFICULTY',14,P['muted'],weight=700)
    f.text(135,151,'PROBLEM',14,P['muted'],weight=700)
    y=185;prev=None
    for q in ordered:
        d=rows[q,MODELS[0]]['difficulty']
        if prev is not None and d!=prev:
            f.line(30,y-17,870,y-17,P['grid'])
            y+=7
        if d!=prev:f.text(32,y+6,d.upper(),16,P['muted'],weight=700)
        f.text(135,y+6,q,19,mono=True)
        for x,m in zip(xs,MODELS):
            label,bg,c=outcome(rows[q,m]);f.rect(x-62,y-15,124,30,bg,stroke=c,rx=7)
            f.text(x,y+6,label,15,c,anchor='middle',weight=700)
        y+=35;prev=d
    f.line(30,y-7,870,y-7,P['grid']);y+=16
    f.text(32,y,'Strict / 10',18,weight=700)
    for x,m in zip(xs,MODELS):
        s=n['summary'][m];assert s['strict_passed']==sum(rows[q,m]['strict']['result']=='PASS' for q in ids)
        f.text(x,y,f"{s['strict_passed']}/10",22,anchor='middle',weight=700)
    y+=31;f.text(32,y,'Contest-aware / 10',17,P['muted'])
    for x,m in zip(xs,MODELS):
        s=n['summary'][m];assert s['spec_solved']==sum(rows[q,m]['spec_solved'] for q in ids);f.text(x,y,f"{s['spec_solved']}/10",19,P['muted'],anchor='middle',weight=700)
    y+=38
    for x,label,c in [(32,'PASS: strict pass',P['teal']),(279,'TOL: separate tolerance pass',P['amber']),(640,'NO CODE: unsolved',P['muted'])]:
        f.dot(x+5,y-5,c,5);f.text(x+17,y,label,15,c)
    f.text(32,y+27,'TOL retains strict failure. NO CODE: 0 tests executed. Not public leaderboard pass@1.',15,P['muted'])
    assert y+27<725
    f.save(out,'original-ten-outcomes.svg')

def relative_index(n,out):
    rows,ids,_=fixed_data(n)
    baseline=n['summary'][MODELS[2]]
    assert baseline['strict_passed']==9 and baseline['spec_solved']==10
    f=Figure(970,490,'Local measured relative index (sample estimate)',
       'Same ten public AtCoder tasks. Index equals configuration solved rate divided by Luna solved rate times 100. Strict indices 100,100,100,88.9; separate contest-aware indices 100,100,100,90. Luna strict 9/10; Luna contest-aware 10/10. One task changes index by 11.1 or 10 points. Not a prediction of published scores.','LCB V6  /  SAME ORIGINAL 10  /  LUNA = 100')
    f.text(28,116,'로컬 실측 기반 상대 지수(표본 추정)',21,P['muted'],weight=700)
    f.text(28,142,'Relative to the exact same 10 selected tasks; not a projected external benchmark.',16,P['muted'])
    panels=[('strict_passed',240,505,'Strict index','Luna = 9/10'),('spec_solved',610,875,'Contest-aware index','Luna = 10/10')]
    for key,left,right,label,sub in panels:
        f.text(left,171,label,20,weight=700);f.text(left,191,sub,15,P['muted'])
        for tick in [0,25,50,75,100]:
            x=left+(right-left)*tick/100
            f.line(x,222,x,386,P['grid'],1.5,dash='4 4' if tick==100 else None)
            f.text(x,215,tick,14,P['muted'],anchor='middle')
    for i,m in enumerate(MODELS):
        y=242+i*43;c=COLORS[m];sm=n['summary'][m]
        f.rect(28,y-12,5,23,c,rx=2);f.text(42,y+5,LABELS[m],20,c,weight=700)
        for key,left,right,_,_ in panels:
            # Since n=10 for each, the solved-rate ratio equals pass-count ratio.
            rate=sm[key]/sm['planned_tasks'];base=baseline[key]/baseline['planned_tasks']
            value=100*rate/base;assert 0<=value<=100
            w=(right-left)*value/100;f.rect(left,y-12,w,24,c,rx=4)
            f.text(left+w+9,y+5,f'{value:.1f}'.rstrip('0').rstrip('.'),18,c,weight=700)
    f.line(28,406,942,406,P['grid'])
    f.text(28,431,'Index = 100 × configuration solved rate / Luna solved rate (same 10 tasks).',17,weight=700)
    f.text(28,453,'One additional task changes the index by 11.1 strict or 10 contest-aware points.',16,P['muted'])
    f.text(28,476,'Small-sample description only; not a prediction of AA scores, general intelligence or public ranking.',15,P['muted'])
    f.save(out,'original-ten-relative-index.svg')

def common_nine(n,out):
    rows,ids,_=fixed_data(n); common=[q for q in ids if all(rows[q,m]['spec_solved'] for m in MODELS)]
    assert len(common)==9 and 'abc389_g' not in common
    f=Figure(900,460,'Source size on the common nine',
      'Nine tasks passed by all four in the contest-tolerance diagnostic view. Each dot is one solution; vertical marker shows median physical source lines; totals at right. Medians 48,47,19,27; totals 542,435,219,213.','LCB V6  /  COMMON 9  /  PHYSICAL SOURCE LINES')
    f.text(28,113,'Includes blank lines and comments; source size is not a quality score.',17,P['muted'])
    x0,x1=202,720
    def xp(v):return x0+(x1-x0)*v/150
    assert max(rows[q,m]['source']['line_count'] for q in common for m in MODELS)<=150
    for v in range(0,151,25):
        x=xp(v);f.line(x,146,x,384,P['grid']);f.text(x,137,v,15,P['muted'],anchor='middle')
    f.text(820,137,'TOTAL',15,P['muted'],anchor='middle',weight=700)
    for i,m in enumerate(MODELS):
        y=177+i*59;c=COLORS[m];values=[rows[q,m]['source']['line_count'] for q in common]
        med=statistics.median(values);total=sum(values)
        ref=n['summary'][m]['common_first9_code_lines'];assert (med,total)==(ref['median'],ref['sum'])
        f.text(28,y+5,LABELS[m],21,c,weight=700)
        # Deterministic vertical offsets keep overlapping dots visible.
        for j,v in enumerate(sorted(values)):
            f.dot(xp(v),y+((j%5)-2)*5,c,5)
        f.line(xp(med),y-20,xp(med),y+20,P['fg'],2.5)
        f.text(xp(med),y+29,f"median {med}",14,P['fg'],anchor='middle')
        f.text(820,y+6,total,22,c,anchor='middle',weight=700)
    f.line(28,399,872,399,P['grid'])
    f.text(28,423,'Each dot = one task; dark marker = median. All four groups contain nine submissions.',15,P['muted'])
    f.text(28,444,'ABC389 G excluded from this size comparison: Terra returned no code.',15,P['muted'])
    f.save(out,'common-nine-source-lines.svg')

def paired_cost(r,out):
    ids=r['paired_evaluated_summary']['ids'];rows={(x['id'],x['model']):x for x in r['case_records']}
    assert len(ids)==23 and set(['arc195_d','abc397_e']).isdisjoint(ids)
    wins=sum(rows[q,MODELS[0]]['metrics']['elapsed_s']<rows[q,MODELS[1]]['metrics']['elapsed_s'] for q in ids)
    assert wins==20
    # Keep the selection order disclosed in the receipt.
    f=Figure(1050,1048,'Local request time and tokens',
      'Paired common 23 actually evaluated local tasks; logarithmic axes show per-request elapsed seconds and completion tokens. GGUF elapsed lower in 20/23. Stopped QAD arc195_d and evaluator-ungraded GGUF abc397_e are excluded from this common set.','LCB V6  /  LOCAL COMMON 23  /  ELAPSED & COMPLETION TOKENS')
    f.text(28,114,'Paired completed requests; same IDs. GGUF had lower measured elapsed time in 20/23.',18,P['muted'])
    f.text(30,150,'PROBLEM',15,P['muted'],weight=700)
    f.text(200,150,'Request elapsed (s, log)',19,P['fg'],weight=700)
    f.text(630,150,'Completion tokens (log)',19,P['fg'],weight=700)
    def pos(v,lo,hi,left,right):return left+(right-left)*(math.log10(v)-math.log10(lo))/(math.log10(hi)-math.log10(lo))
    panels=[('elapsed_s',10,4000,200,580,[10,30,100,300,1000,3000]),('completion_tokens',500,100000,630,1010,[500,1000,3000,10000,30000,100000])]
    y=202;last=202+23*33
    for _,lo,hi,left,right,ticks in panels:
        for v in ticks:
            x=pos(v,lo,hi,left,right);f.line(x,184,x,last-7,P['grid']);f.text(x,174,f'{v:,}',14,P['muted'],anchor='middle')
    for idx,q in enumerate(ids):
        yy=y+idx*33;d=rows[q,MODELS[0]]['difficulty'][0].upper()
        f.text(28,yy+5,q,17,mono=True);f.text(164,yy+5,d,14,P['muted'],weight=700)
        if idx%2==0:f.line(28,yy+13,1022,yy+13,'#ebf0f2')
        for key,lo,hi,left,right,_ in panels:
            a,b=[rows[q,m]['metrics'][key] for m in MODELS[:2]];assert lo<=a<=hi and lo<=b<=hi
            xa,xb=pos(a,lo,hi,left,right),pos(b,lo,hi,left,right)
            f.line(xa,yy-4,xb,yy+4,P['muted'],1.8);f.dot(xa,yy-4,COLORS[MODELS[0]],5);f.dot(xb,yy+4,COLORS[MODELS[1]],5,square=True)
    f.line(28,972,1022,972,P['grid'])
    f.dot(35,994,COLORS[MODELS[0]],6);f.text(50,999,'GGUF',16,COLORS[MODELS[0]],weight=700)
    f.dot(145,994,COLORS[MODELS[1]],6,square=True);f.text(160,999,'QAD',16,COLORS[MODELS[1]],weight=700)
    f.text(253,999,'E/M/H = dataset difficulty. Excludes arc195_d (QAD stopped) and abc397_e (GGUF ungraded).',15,P['muted'])
    f.text(28,1026,'Elapsed includes completed-request overhead; both axes logarithmic. Not a controlled backend speed or hosted latency comparison.',14,P['muted'])
    f.save(out,'local-common23-request-cost.svg')

def aa_context(r,out):
    aa=r['published_reference_scores']['artificial_analysis'];rows=aa['rows'];assert len(rows)==6
    f=Figure(1020,545,'Published agentic benchmark context',
      'Artificial Analysis exact reported model and effort settings on Terminal-Bench 4.1 (mean pass@1) and FrontierCode-AA 2.0 (mean rubric score), separate metrics. Published model-level values are not this local quantized or original-ten study.','ARTIFICIAL ANALYSIS  /  PUBLISHED MODEL LEVEL  /  LOOKUP 2026-12-23')
    f.text(28,115,'Different task families and scoring; not the selected AtCoder pilot.',17,P['muted'])
    f.text(315,151,'Terminal-Bench 4.1',20,weight=700);f.text(315,173,'mean pass@1 · 66 tasks',15,P['muted'])
    f.text(680,151,'FrontierCode-AA 2.0',20,weight=700);f.text(680,173,'mean rubric score · 132 tasks',15,P['muted'])
    panels=[('terminal_bench_percent',315,625),('frontiercode_aa_percent',680,990)]
    model_colors={'Muse Glimmer 1.5':P['teal'],'GPT-6 Luna':P['violet'],'GPT-6.1 Terra':P['blue'],'Claude Haiku 5.5':P['haiku'],'Gemini Helium':P['slate']}
    for _,left,right in panels:
        for tick in [0,25,50,75,100]:
            x=left+(right-left)*tick/100
            f.line(x,204,x,454,P['grid']);f.text(x,197,f'{tick}%',14,P['muted'],anchor='middle')
    for i,r0 in enumerate(rows):
        y=224+i*41;c=model_colors[r0['model']];outline=r0['model']=='Claude Haiku 5.5' and r0['effort']=='max'
        f.text(28,y+4,r0['model'],18,c,weight=700);f.text(233,y+4,r0['effort'],16,c)
        for key,left,right in panels:
            v=r0[key];assert 0<=v<=100;w=(right-left)*v/100
            f.rect(left,y-11,w,22,P['bg'] if outline else c,stroke=c if outline else None,rx=4);f.text(left+w+9,y+5,f'{v:.1f}%',16,c,weight=700)
    f.line(28,475,992,475,P['grid'])
    f.text(28,501,'Model-level published results; Glimmer is not a local checkpoint. Haiku max outlined.',16,P['muted'])
    f.text(28,524,'Separate metrics; no overall coding-intelligence rank. See article table and primary evaluator sources.',15,P['muted'])
    f.save(out,'published-aa-context.svg')

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--receipts',type=pathlib.Path,required=True)
    p.add_argument('--out',type=pathlib.Path,required=True)
    args=p.parse_args();args.out.mkdir(parents=True,exist_ok=True)
    n=read(args.receipts,'frontier-original10-comparison-receipt.json');r=read(args.receipts,'reproduction-receipt.json')
    outcome_matrix(n,args.out);relative_index(n,args.out);common_nine(n,args.out);paired_cost(r,args.out);aa_context(r,args.out)

if __name__=='__main__':main()
