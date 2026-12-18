"""Controlli locali della consegna. Nessun accesso web o modifica del progetto."""
from pathlib import Path
from decimal import Decimal
import csv, json, hashlib
R=Path(__file__).resolve().parent
N='non trovato'
def read(name):
 with (R/name).open(encoding='utf-8',newline='') as f:
  q=csv.DictReader(f);return q.fieldnames,list(q)
headers=['giunto','grado_di_liberta','direzione_positiva','minimo_gradi','massimo_gradi','tipo','popolazione','fonte','url','pagina_o_tabella','note']
h,lim=read('limiti.csv');assert h==headers
assert len(lim)==144
assert all(r['tipo'] in {'attivo','passivo'} for r in lim)
assert all(all(v is not None and v!='' for v in r.values()) for r in lim)
num=[r for r in lim if r['massimo_gradi']!=N];assert len(num)==36
assert len(lim)-len(num)==108
assert all(r['tipo']=='passivo' and r['url']=='https://pubmed.ncbi.nlm.nih.gov/7136564/' and 'Roaas' in r['fonte'] for r in num)
# Medie del testo RESULTS, non ricostruzioni della tabella appiattita.
means={'anca_bilaterale':{'flessione':'120','estensione':'9.5','abduzione':'38.5','adduzione':'30.5','rotazione_esterna':'33.6','rotazione_interna':'32.5'},'ginocchio_bilaterale':{'flessione':'143.7','iperestensione':'1.6'},'caviglia_bilaterale':{'dorsiflessione':'15.3','flessione_plantare':'39.6'},'piede_complesso_bilaterale':{'varus':'27.7','valgus':'27.7'}}
for j,ds in means.items():
 for d,v in ds.items():
  a=[r for r in num if r['giunto']==j and r['grado_di_liberta']==d and r['note'].startswith('statistica=media_end_range;')]
  assert len(a)==1 and Decimal(a[0]['massimo_gradi'])==Decimal(v)
_,models=read('limiti_modelli.csv');assert len(models)==14
expect={'Arnold2010':[(-20,90),(-40,10),(-40,40),(0,100),(-40,20),(-20,20),(-30,30)],'Rajagopal2016':[(-30,120),(-50,30),(-40,40),(0,120),(-40,30),(-20,20),(-30,30)]}
for model,pairs in expect.items():
 rr=[r for r in models if r['modello']==model]
 assert [(Decimal(r['minimo_gradi']),Decimal(r['massimo_gradi'])) for r in rr]==pairs
 assert all('NON estratto' in r['metodo'] for r in rr)
_,amp=read('ampiezze_colonna.csv');assert len(amp)==50
assert len([r for r in amp if r['pagina_o_tabella']=='Table 2'])==27
assert len([r for r in amp if 'Morita D' in r['fonte']])==13
assert all('INFERITO' in r['note'] for r in amp if 'Morita D' in r['fonte'])
assert len([r for r in amp if 'SECONDARIO:' in r['note']])==10
_,reg=read('registro_fonti.csv');assert len(reg)==65 and len({r['url'] for r in reg})==65
_,down=read('download.csv');assert len(down)==0
assert not list((R/'files').iterdir())
conf=(R/'conflitti.md').read_text()
assert '| ginocchio_bilaterale / flessione_estensione | [0, 100]°' in conf
assert '| C0-T1 / flessione-estensione | 94.5°' in conf
assert '24.5°' in conf and '23.4°' in conf and '39.7°' in conf
for name in ['README.md','convenzioni.md','conflitti.md','lacune.md','scaricati_citati_non_aperti.md']:assert (R/name).stat().st_size>0
files=[p for p in R.iterdir() if p.is_file() and p.suffix not in {'.zip'} and p.name!='verifica.json']
report={'esito':'OK','data_ricerca':'2026-12-15','limiti_righe':len(lim),'limiti_numerici':len(num),'segnaposto':len(lim)-len(num),'intervalli_modelli_da_articolo':len(models),'ampiezze_colonna':len(amp),'url_distinti_registrati':len(reg),'file_sorgente_scaricati':0,'restrizioni':['ricerca parziale','nessuna estrazione di .osim nella ricerca (fatta dopo, a parte: estrai_osim.py)','non pronto per certificare possibilità anatomica','fonti originali non tutte recuperate','controlli locali non sostituiscono verifica primaria indipendente'],'sha256':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(files)}}
(R/'verifica.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({k:v for k,v in report.items() if k!='sha256'},ensure_ascii=False,indent=2))
