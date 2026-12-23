import json,math,html,pathlib
p=pathlib.Path(__file__).resolve().parent
d=json.loads((p.parents[2]/'posts'/'muse-glimmer-1-5-sol-hard-coding-deathmatch'/'deathmatch-summary.json').read_text()); rows=d['tasks']; agg=d['aggregate']
# This receipt's wall-time figure uses a fixed logarithmic domain. Reject
# nonfinite, nonpositive or out-of-domain inputs before writing any figure.
TIME_MIN, TIME_MAX = 30.0, 3200.0
for row in rows:
 for model,field in [('gguf','api_observed_wall_s'),('sol','parent_observed_wall_s')]:
  t = row[model][field]
  if isinstance(t,bool) or not isinstance(t,(int,float)) or not math.isfinite(t) or not TIME_MIN <= t <= TIME_MAX:
   raise ValueError(f"wall time outside finite log domain [{TIME_MIN},{TIME_MAX}]: {row['task']} {model}")

fg='#17243a'; muted='#526279'; grid='#e5eaf1'; blue='#176da3'; orange='#b65012'; green='#157749'; red='#bd3d3a'; amber='#9a6607'; gray='#64748b'
def esc(v):return html.escape(str(v))
def text(x,y,s,size=15,color=fg,weight=400,anchor='start'):
 return f'<text x="{x}" y="{y}" font-family="Arial, Helvetica, sans-serif" font-size="{size}" font-weight="{weight}" text-anchor="{anchor}" fill="{color}">{esc(s)}</text>'
def rect(x,y,w,h,fill):return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}"/>'
def line(x1,y1,x2,y2,color=grid,width=1):return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" stroke-width="{width}"/>'
def circle(x,y,r,fill):return f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}"/>'
def svg(filename,w,h,title,description,body):
 s=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" aria-labelledby="title description"><title id="title">{esc(title)}</title><desc id="description">{esc(description)}</desc>{rect(0,0,w,h,"#ffffff")}'+''.join(body)+'</svg>\n'
 (p/filename).write_text(s)
# 1: Strict versus spec diagnostic. Same denominator, separate panels.
w,h=1040,450; b=[text(36,38,'Hard-only coding pilot: outcomes',25,fg,700),text(36,64,'Counts across 10 tasks per model. Diagnostics do not replace strict results.',15,muted)]
x0=230; sw=66
for panel,y,keys,colors in [
 ('Strict original checker',110,['strict_pass_tasks','strict_wrong_answer_tasks','strict_runtime_error_tasks','strict_not_executed_tasks'],[green,amber,red,gray]),
 ('Separate problem-spec diagnostic',272,['spec_diagnostic_pass_tasks','spec_diagnostic_ungraded_tasks'],[green,gray])]:
 b.append(text(36,y,panel,19,fg,700))
 for j,(k,name) in enumerate([('gguf','Glimmer GGUF'),('sol','GPT-6.2 Sol')]):
  by=y+23+j*43;b.append(text(36,by+21,name,15,fg,600));x=x0
  for key,color in zip(keys,colors):
   n=agg[k][key]
   if n:
    b.append(rect(x,by,n*sw,27,color));b.append(text(x+n*sw/2,by+19,n,15,'#ffffff',700,'middle'));x+=n*sw
  b.append(text(x+12,by+20,'10',14,muted))
 pos=x0;leg= [('PASS',green),('Text mismatch',amber),('Runtime error',red),('Not executed',gray)] if y==110 else [('Spec-valid pass',green),('Ungraded',gray)]
 for label,c in leg:
  b.append(rect(pos,y+117,13,13,c));b.append(text(pos+18,y+128,label,13,muted));pos+=max(87,len(label)*7+27)
b.append(text(36,430,'Sol includes one disclosed self-tested task (ARC192 E); diagnostic is separate from strict grading.',13,muted))
svg('deathmatch-outcomes.svg',w,h,'Original strict outcomes and separated diagnostics','Strict GGUF 6 pass, 1 text mismatch, 3 runtime errors; Sol 7 pass, 1 text mismatch, 1 runtime error, 1 not executed. Spec diagnostic GGUF 8 pass/2 ungraded, Sol 9 pass/1 ungraded.',b)
# 2: point chart, log time axis and exact values; different protocol labels.
w,h=1040,600;b=[text(36,38,'Observed response wall time by problem',25,fg,700),text(36,64,'Logarithmic seconds axis; local sequential HTTP vs native parent orchestration wall.',15,muted)]
x0,x1=235,730
def x(t):return x0+(math.log10(t)-math.log10(TIME_MIN))/(math.log10(TIME_MAX)-math.log10(TIME_MIN))*(x1-x0)
for t in [30,60,120,300,600,1200,3000]:
 xx=x(t);b.append(line(xx,119,xx,521));b.append(text(xx,543,str(t),13,muted,400,'middle'))
b.append(text(36,104,'Task',14,muted,600))
b.append(circle(771,98,6,blue));b.append(text(785,103,'GGUF s',14,muted,600));b.append(circle(908,98,6,orange));b.append(text(920,103,'Sol s',14,muted,600))
for i,r in enumerate(rows):
 y=141+i*37;gg=r['gguf']['api_observed_wall_s'];so=r['sol']['parent_observed_wall_s']
 b.append(text(36,y+5,r['task'],15,fg,600));b.append(line(x(so),y,x(gg),y,'#b9c6d7',2));b.append(circle(x(gg),y,7,blue));b.append(circle(x(so),y,6,orange))
 b.append(text(851,y+5,f'{gg:,.1f}',15,blue,600,'end'));b.append(text(990,y+5,f'{so:,.1f}',15,orange,600,'end'))
b.append(text(36,575,'Different timing protocols; ARC192 E native self-tested. Separation is not a controlled inference-speed ratio.',13,muted))
svg('deathmatch-wall-time.svg',w,h,'Observed response wall time','Local and native parent-observation per-task durations; exact measurement types differ; log scale.',b)
# 3: each ordinal rubric means, not weighted or composite.
w,h=1040,485;b=[text(36,38,'Independent blind code-review dimensions',25,fg,700),text(36,64,'Mean ordinal rating across 10 paired tasks; four separate 0–3 dimensions, no composite.',15,muted)]
labels=[('complexity_feasibility','Complexity feasibility'),('boundary_handling','Boundary handling'),('clarity','Clarity'),('portability','Portability')]
x0=255;unit=210
for i,(key,label) in enumerate(labels):
 y=126+i*78;b.append(text(36,y+21,label,16,fg,600))
 for j,(k,c) in enumerate([('gguf',blue),('sol',orange)]):
  by=y+j*26;v=agg[k]['static_rubric_mean'][key];b.append(rect(x0,by,3*unit,20,'#edf1f5'));b.append(rect(x0,by,v*unit,20,c));b.append(text(x0+v*unit+9,by+15,f'{v:.1f}',14,c,700))
 for tick in [0,1,2,3]:
  xx=x0+tick*unit;b.append(text(xx,446,str(tick),12,muted,400,'middle')) if i==3 else None
b.append(rect(36,85,14,14,blue));b.append(text(56,97,'Glimmer GGUF',14,muted,600));b.append(rect(215,85,14,14,orange));b.append(text(235,97,'GPT-6.2 Sol',14,muted,600))
b.append(text(36,471,'ARC192 E native self-tested. Scores characterize reviewed source, not an official benchmark.',13,muted))
svg('deathmatch-code-quality.svg',w,h,'Blind static code review dimensions','GGUF means complexity 2.3, boundary 3.0, clarity 1.9, portability 2.2. Sol means 3.0, 3.0, 2.7, 3.0.',b)
