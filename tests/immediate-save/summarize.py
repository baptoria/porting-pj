# Aggregate only the final trials anchored at a stream that actually wrote bytes.
from pathlib import Path
from collections import Counter
from statistics import mean, median
import json
out=Path('artifacts/immediate-save')
def read(name):
    return [json.loads(line) for line in (out/(name+'.jsonl')).read_text(encoding='utf-8').splitlines()]
def distribution(values):
    return {'n':len(values),'mean':round(mean(values),2),'median':round(median(values),2),'max':round(max(values),2),'min':round(min(values),2)}
def rate(a,b,k):
    return 1000*(b[k]-a[k])/(b['at']-a['at'])
def table(headers,rows):
    return '\n'.join(['| '+' | '.join(headers)+' |','|'+'|'.join(['---']*len(headers))+'|']+['| '+' | '.join(map(str,row))+' |' for row in rows])
def counts(rows,k):
    return str(sum(x[k] for x in rows))+'/'+str(len(rows))
def stats(v):
    return ' / '.join(f"{v[k]:.1f}" for k in ('mean','median','max'))
modes={'tab':'탭 닫기','window':'창 닫기','crash':'프로세스 강제 종료','reload':'새로고침','back':'뒤로가기','switch-tab':'다른 탭으로 전환 후 닫기','switch-app':'다른 앱으로 전환 후 닫기'}
times=['0','100','250','500','1000','2000','5000','done']
result={'matrix':{},'performance':[]}
matrix=[];external=[]
for linked in ['false','true']:
    rows=read('timed-matrix-current-'+linked)
    assert len(set((x['mode'],x['trial']) for x in rows))==len(rows)==70
    result['matrix'][linked]={'cases':len(rows),'latest':sum(x['latest'] for x in rows),'confirmed':counts([x for x in rows if x['wait']=='done'],'latest'),'requestedMs':{t:distribution([x['requestedMs'] for x in rows if x['wait']==t]) for t in times}}
    for mode,label in modes.items():
        part=[x for x in rows if x['mode']==mode]
        group=[[x for x in part if x['wait']==t] for t in times]
        matrix.append([label,'연결' if linked=='true' else '미연결',*[counts(g,'latest') for g in group]])
        if linked=='true':external.append([label,*[counts(g,'externalLatest') for g in group]])
headers=['동작','외부 폴더','즉시','100 ms','250 ms','500 ms','1초','2초','5초','완료 표시']
(out/'matrix-table.md').write_text(table(headers,matrix)+'\n\n'+table([headers[0]]+headers[2:],external),encoding='utf-8')
performance=[];cost=[]
for version,label in [('priorImmediate','직전'),('current','핫픽스')]:
    rows=read('timed-performance-'+version)
    assert len(set((x['count'],x['speed'],x['i']) for x in rows))==len(rows)==18
    for n in [1,10,40]:
        for speed in [1,2]:
            group=[x for x in rows if x['count']==n and x['speed']==speed]
            raw={k:[] for k in ['recognize','commit','total','mirror','cpu','heap','frames','audio','raf','maxGap','idleCpu','idleFrames','idleAudio','idlePacks','idleEvents','packs','batches']}
            for x in group:
                c=x['commit'];end=x['closeAt'];o=x['observations']
                events=o['events']
                rx=events[-1]['at'] if version=='current' else max(t for t in o['pack'] if t<=c)
                raw['recognize'].append(rx-end);raw['commit'].append(c-rx);raw['total'].append(c-end)
                raw['mirror'].append(o['mirrors'][-1]-end)
                a,b=x['first'],x['after2s'];ia,ib=x['idleStart'],x['idleEnd']
                raw['cpu'].append(rate(a,b,'cpu')*100);raw['heap'].append((b['heap']-a['heap'])/1048576)
                for k in ['frames','raf','audio']: raw[k].append(rate(a,b,k))
                raw['maxGap'].append(b['maxGap'])
                for k in ['cpu','frames','audio']:raw['idle'+k.capitalize()].append(rate(ia,ib,k)*(100 if k=='cpu' else 1))
                raw['idlePacks'].append(ib['full']-ia['full']);raw['idleEvents'].append(ib['events']-ia['events'])
                raw['packs'].append(b['full']-a['full']);raw['batches'].append(len(events))
            v={k:distribution(values) for k,values in raw.items()}
            result['performance'].append({'version':version,'count':n,'speed':speed,**v})
            performance.append([label,n,str(speed)+'×',*[stats(v[k]) for k in ['recognize','commit','total','mirror']]])
            cost.append([label,n,str(speed)+'×',*[f"{v[k]['median']:.2f}" for k in ['idleCpu','cpu','heap','frames','raf','audio']],f"{v['maxGap']['max']:.1f}"])
(out/'perf-table.md').write_text(table(['빌드','파일','배속','닫기→감지/주기 요청','감지/요청→IDB','닫기→IDB','닫기→외부 검증'],performance)+'\n\n'+table(['빌드','파일','배속','유휴 CPU %','기록 CPU %','렌더러 힙 Δ MiB','DOS 화면 갱신/s','rAF/s','오디오 공급 프레임/s','최장 rAF 간격 ms'],cost),encoding='utf-8')
(out/'summary.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
