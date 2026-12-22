from pathlib import Path
import sys
root=Path(sys.argv[1]) if len(sys.argv)>1 else Path.cwd()
p=root/'app.js'
if not p.is_file():
    raise SystemExit('Nenalezen app.js. Spustte v koreni repozitare nebo zadejte jeho cestu.')
old="if(location.search.includes('editor=mail') && !document.getElementById('purEditorDialog')) location.replace('/mail-client?return=1');"
new="if(typeof location.search === 'string' && location.search && new URLSearchParams(location.search).get('editor') === 'mail' && !document.getElementById('purEditorDialog')) location.replace('/mail-client?return=1');"
raw=p.read_bytes(); a=old.encode(); b=new.encode()
if raw.count(a)==0 and raw.count(b)==1:
    print('Oprava jiz aplikovana.'); sys.exit(0)
if raw.count(a)!=1:
    raise SystemExit('Zdroj neodpovida ocekavane verzi. Soubor nebyl zmenen.')
p.write_bytes(raw.replace(a,b,1))
print('Opraven app.js. Spustte npm test.')
