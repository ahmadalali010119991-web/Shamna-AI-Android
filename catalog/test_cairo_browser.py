"""Exercise the actual Cairo font and default/persistent choice in headless Chrome."""
import pathlib,subprocess,re,json,shutil,tempfile,threading,http.server,html
root=pathlib.Path(__file__).resolve().parents[1]
a=root/'app/src/main/assets'
chrome=shutil.which('google-chrome') or shutil.which('chromium')
assert chrome,'browser required'
script=r"""
(async()=>{
 const results=[];function check(v,n){if(!v)throw Error(n);results.push(n)}
 try{
  check(await typographyReady,'all bundled fonts loaded');
  check($('fontChoice').value==='Cairo','fresh installation defaults to Cairo');
  check(document.fonts.check('800 48px "Midan Cairo"','الخبر العاجل'),'real Cairo 800 loaded');
  font(80,700);check(g.font.startsWith('800 '),'news bold uses ExtraBold');
  font(80,400);check(!g.font.startsWith('800 '),'regular remains available');
  $('fontChoice').value='Noto';$('fontChoice').dispatchEvent(new Event('change'));
  check(localStorage.getItem(preferredFontKey)==='Noto','explicit change persisted');
  font(80,700);check(/^(bold|700) /.test(g.font),'other families retain bold weight');
  $('resetTypography').click();check($('fontChoice').value==='Cairo','reset restores Cairo');
  check(localStorage.getItem(preferredFontKey)==='Cairo','reset persisted');
  for(const mode of ['news','quote','official']){switchTemplate(mode);check($('fontChoice').value==='Cairo','Cairo retained in '+mode);}
  const x=document.createElement('pre');x.id='testResults';x.textContent=JSON.stringify({ok:true,results});document.body.append(x);
 }catch(e){const x=document.createElement('pre');x.id='testResults';x.textContent=JSON.stringify({ok:false,results,error:String(e.stack||e)});document.body.append(x);}
})();
"""
p=a/'font-test.html';p.write_text((a/'index.html').read_text().replace('</body>','<script>'+script+'</script></body>'))
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),lambda *args,**kw:Quiet(*args,directory=str(a),**kw))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with tempfile.TemporaryDirectory() as profile:
  proc=subprocess.run([chrome,'--headless','--disable-gpu','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,'--virtual-time-budget=15000','--dump-dom','http://127.0.0.1:'+str(server.server_port)+'/font-test.html'],capture_output=True,text=True,timeout=90)
  match=re.search(r'<pre id="testResults">(.*?)</pre>',proc.stdout,re.S)
  assert match,proc.stderr[-1500:]
  result=json.loads(html.unescape(match.group(1)));print(result,flush=True)
  assert result['ok'],result
finally:
 server.shutdown();p.unlink(missing_ok=True)
