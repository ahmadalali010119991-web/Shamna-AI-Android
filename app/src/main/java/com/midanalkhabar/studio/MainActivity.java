package com.midanalkhabar.studio;
import android.app.Activity;
import android.os.Bundle;
import android.content.*;
import android.graphics.Color;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
public class MainActivity extends Activity {
private static final String HOME="file:///android_asset/index.html";
private static final int PICK=400;
private ValueCallback<Uri[]> pending;
private WebView web;
private final ExecutorService worker=Executors.newSingleThreadExecutor();
private final ExecutorService aiWorker=Executors.newSingleThreadExecutor();
private final ExecutorService libraryWorker=Executors.newSingleThreadExecutor();
@Override public void onCreate(Bundle state){
super.onCreate(state);getWindow().setStatusBarColor(Color.rgb(8,21,34));getWindow().setNavigationBarColor(Color.rgb(8,21,34));
web=new WebView(this);web.setBackgroundColor(Color.rgb(8,21,34));WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(true);s.setAllowFileAccessFromFileURLs(false);s.setAllowUniversalAccessFromFileURLs(false);s.setBlockNetworkLoads(true);s.setJavaScriptCanOpenWindowsAutomatically(false);
web.addJavascriptInterface(new Native(),"MidanNative");
web.setWebViewClient(new WebViewClient(){@Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest request){return !HOME.equals(request.getUrl().toString());}@Override public boolean shouldOverrideUrlLoading(WebView w,String url){return !HOME.equals(url);}});
web.setWebChromeClient(new WebChromeClient(){@Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> callback,FileChooserParams params){if(pending!=null)pending.onReceiveValue(null);pending=callback;Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("image/*");try{startActivityForResult(i,PICK);}catch(ActivityNotFoundException e){pending.onReceiveValue(null);pending=null;notice("تعذر فتح معرض الصور");}return true;}});
setContentView(web);web.loadUrl(HOME);}
@Override protected void onActivityResult(int requestCode,int resultCode,Intent data){super.onActivityResult(requestCode,resultCode,data);if(requestCode==PICK&&pending!=null){pending.onReceiveValue(resultCode==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);pending=null;}}
private void notice(String t){runOnUiThread(()->Toast.makeText(this,t,Toast.LENGTH_LONG).show());}
private static byte[] png(String s)throws IOException{final String prefix="data:image/png;base64,";if(s==null||!s.startsWith(prefix)||s.length()>48_000_000)throw new IOException("invalid PNG");byte[] b=Base64.decode(s.substring(prefix.length()),Base64.DEFAULT);if(b.length<8||(b[0]&255)!=137||b[1]!=80||b[2]!=78||b[3]!=71)throw new IOException("invalid PNG header");return b;}
private static String name(String n){return n!=null&&n.matches("Midan-News-[A-Za-z0-9-]+\\.png")?n:"Midan-News-"+System.currentTimeMillis()+".png";}
private void aiResult(String id,JSONObject result){runOnUiThread(()->{if(web!=null&&!isFinishing()&&!isDestroyed())web.evaluateJavascript("window.midanAIResult("+JSONObject.quote(id)+","+result.toString()+")",null);});}

private String publicPhotoTitle(String id){switch(id==null?"":id){
case "sharaa": return "Ahmed_al-Sharaa_in_May_2025.jpg";
case "shaibani": return "Asaad_al-Shaibani_in_February_2026.jpg";
case "safadi": return "Ayman_Safadi_2024_(cropped).jpg";
case "rubio": return "Official_Portrait_of_Secretary_Rubio_Headshot.jpg";
case "guterres": return "Antonio_Guterres_2025_headshot.jpg";
default:return null;}}
private void libraryResult(String id,JSONObject result){runOnUiThread(()->{if(web!=null&&!isFinishing()&&!isDestroyed())web.evaluateJavascript("window.midanLibraryResult("+JSONObject.quote(id)+","+result.toString()+")",null);});}
private static String md5(String value)throws Exception{byte[] hash=java.security.MessageDigest.getInstance("MD5").digest(value.getBytes(StandardCharsets.UTF_8));StringBuilder out=new StringBuilder();for(byte b:hash)out.append(String.format(java.util.Locale.US,"%02x",b&255));return out.toString();}
private byte[] getPublicPhoto(String title)throws Exception{
String hash=md5(title);File cache=new File(getCacheDir(),"public-"+hash+".jpg");if(cache.isFile()&&cache.length()>0&&cache.length()<10000000){try(InputStream in=new FileInputStream(cache)){return readImage(in);}}
String encoded=java.net.URLEncoder.encode(title,"UTF-8").replace("+","%20");
String url="https://upload.wikimedia.org/wikipedia/commons/"+hash.substring(0,1)+"/"+hash.substring(0,2)+"/"+encoded;
HttpsURLConnection conn=(HttpsURLConnection)new URL(url).openConnection();conn.setConnectTimeout(10000);conn.setReadTimeout(18000);conn.setInstanceFollowRedirects(false);conn.setRequestProperty("User-Agent","MidanStudio/1.3 Android news editor (Wikimedia Commons)");
try{if(conn.getResponseCode()!=200||conn.getContentType()==null||!conn.getContentType().startsWith("image/"))throw new IOException("image unavailable");byte[] b;try(InputStream in=conn.getInputStream()){b=readImage(in);}android.graphics.BitmapFactory.Options o=new android.graphics.BitmapFactory.Options();o.inJustDecodeBounds=true;android.graphics.BitmapFactory.decodeByteArray(b,0,b.length,o);if(o.outWidth<=0||o.outHeight<=0||((long)o.outWidth*o.outHeight)>40000000L)throw new IOException("invalid dimensions");try(FileOutputStream f=new FileOutputStream(cache)){f.write(b);}return b;}finally{conn.disconnect();}}
private static byte[] readImage(InputStream in)throws IOException{ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[8192];int n;while((n=in.read(buf))!=-1){if(out.size()+n>10000000)throw new IOException("too large");out.write(buf,0,n);}return out.toByteArray();}

private final ExecutorService catalogWorker=Executors.newSingleThreadExecutor();
private static String cleanMeta(String s){return android.text.Html.fromHtml(s==null?"":s,android.text.Html.FROM_HTML_MODE_LEGACY).toString().replaceAll("\\s+"," ").trim();}
private static String enc(String s)throws Exception{return java.net.URLEncoder.encode(s,"UTF-8");}
private long portraitBackoffUntil=0L;
private byte[] catalogHttp(String url,int max,boolean image)throws Exception{
 if(System.currentTimeMillis()<portraitBackoffUntil)throw new IOException("rate limit cooldown");
 URL u=new URL(url);String host=u.getHost();if(!"https".equals(u.getProtocol())||!(host.equals("www.wikidata.org")||host.equals("en.wikipedia.org")||host.equals("commons.wikimedia.org")||host.equals("upload.wikimedia.org")))throw new IOException("host");
 HttpsURLConnection c=(HttpsURLConnection)u.openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(12000);c.setReadTimeout(18000);c.setRequestProperty("User-Agent","MidanStudio/1.4 (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)");try{int status=c.getResponseCode();if(status==429){long seconds=300;try{seconds=Math.max(300,Long.parseLong(c.getHeaderField("Retry-After")));}catch(Exception ignored){}portraitBackoffUntil=System.currentTimeMillis()+Math.min(86400,seconds)*1000L;throw new IOException("HTTP 429");}if(status!=200)throw new IOException("HTTP "+status);if(image&&(c.getContentType()==null||!c.getContentType().startsWith("image/")))throw new IOException("type");try(InputStream in=c.getInputStream()){ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1){if(out.size()+n>max)throw new IOException("size");out.write(b,0,n);}return out.toByteArray();}}finally{c.disconnect();}
}
private JSONObject catalogJson(String url)throws Exception{return new JSONObject(new String(catalogHttp(url,5000000,false),StandardCharsets.UTF_8));}
private byte[] jpgResize(byte[] input,int side)throws Exception{android.graphics.BitmapFactory.Options o=new android.graphics.BitmapFactory.Options();o.inJustDecodeBounds=true;android.graphics.BitmapFactory.decodeByteArray(input,0,input.length,o);if(o.outWidth<=0||o.outHeight<=0||((long)o.outWidth*o.outHeight)>50000000L)throw new IOException("dimensions");o.inJustDecodeBounds=false;o.inSampleSize=Math.max(1,Math.min(o.outWidth,o.outHeight)/side);android.graphics.Bitmap b=android.graphics.BitmapFactory.decodeByteArray(input,0,input.length,o);if(b==null)throw new IOException("decode");float scale=Math.min(1f,(float)side/Math.max(b.getWidth(),b.getHeight()));android.graphics.Bitmap r=android.graphics.Bitmap.createScaledBitmap(b,Math.max(1,Math.round(b.getWidth()*scale)),Math.max(1,Math.round(b.getHeight()*scale)),true);ByteArrayOutputStream out=new ByteArrayOutputStream();r.compress(android.graphics.Bitmap.CompressFormat.JPEG,86,out);if(r!=b)r.recycle();b.recycle();return out.toByteArray();}
private byte[] readSmall(File f,int max)throws Exception{try(InputStream in=new FileInputStream(f)){ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1){if(out.size()+n>max)throw new IOException("size");out.write(b,0,n);}return out.toByteArray();}}
private void writeAtomic(File f,byte[] b)throws Exception{android.util.AtomicFile a=new android.util.AtomicFile(f);FileOutputStream stream=a.startWrite();try{stream.write(b);a.finishWrite(stream);}catch(Exception e){a.failWrite(stream);throw e;}}
private String metaVal(JSONObject m,String k){JSONObject v=m.optJSONObject(k);return v==null?"":cleanMeta(v.optString("value"));}
private boolean editorialRestrictions(String value){if(value==null||value.trim().isEmpty())return true;for(String s:value.split("[,;|]")){String x=s.trim().toLowerCase(java.util.Locale.ROOT);if(!x.isEmpty()&&!x.equals("personality")&&!x.equals("personality rights")&&!x.equals("personality-rights")&&!x.equals("restriction-personality"))return false;}return true;}
private String commonsHttps(String value,String host){
 try{if(value==null||value.trim().isEmpty())return "";String s=value.trim();if(s.startsWith("//"))s="https:"+s;URL u=new URL(s);if(!host.equalsIgnoreCase(u.getHost())||u.getUserInfo()!=null||(u.getPort()!=-1&&u.getPort()!=443)||!("https".equals(u.getProtocol())||"http".equals(u.getProtocol())))return "";return "https://"+host+u.getFile();}catch(Exception e){return "";}
}
private JSONObject resolvePortrait(String title,boolean thumb)throws Exception{
 String key=md5(title);File dir=new File(getFilesDir(),"politician-portraits");if(!dir.exists()&&!dir.mkdirs())throw new IOException("storage");File large=new File(dir,key+".jpg"),small=new File(dir,key+"-thumb.jpg"),metadata=new File(dir,key+".json");
 if(!large.isFile()||!small.isFile()||!metadata.isFile()){
 JSONObject pages=catalogJson("https://en.wikipedia.org/w/api.php?action=query&prop=pageprops&ppprop=wikibase_item&redirects=1&format=json&titles="+enc(title)).getJSONObject("query").getJSONObject("pages");
 JSONObject page=pages.getJSONObject(pages.keys().next());String qid=page.getJSONObject("pageprops").getString("wikibase_item");if(!qid.matches("Q[0-9]+"))throw new IOException("qid");
 JSONObject entity=catalogJson("https://www.wikidata.org/w/api.php?action=wbgetentities&props=claims&format=json&ids="+qid).getJSONObject("entities").getJSONObject(qid);
 JSONObject claims=entity.getJSONObject("claims");org.json.JSONArray humans=claims.optJSONArray("P31");boolean human=false;if(humans!=null)for(int i=0;i<humans.length();i++){JSONObject v=humans.getJSONObject(i).getJSONObject("mainsnak").optJSONObject("datavalue");if(v!=null&&"Q5".equals(v.getJSONObject("value").optString("id")))human=true;}if(!human)throw new IOException("not person");
 org.json.JSONArray images=claims.getJSONArray("P18");String file="";for(int i=0;i<images.length();i++){JSONObject row=images.getJSONObject(i);JSONObject v=row.getJSONObject("mainsnak").optJSONObject("datavalue");if(!"deprecated".equals(row.optString("rank"))&&v!=null){file=v.optString("value");if(!file.isEmpty())break;}}if(file.isEmpty())throw new IOException("no image");
 JSONObject cp=catalogJson("https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=960&redirects=1&format=json&titles="+enc("File:"+file)).getJSONObject("query").getJSONObject("pages");JSONObject filePage=cp.getJSONObject(cp.keys().next()),info=filePage.getJSONArray("imageinfo").getJSONObject(0),ext=info.getJSONObject("extmetadata");String lic=metaVal(ext,"LicenseShortName"),author=metaVal(ext,"Artist"),licUrl=metaVal(ext,"LicenseUrl"),restr=metaVal(ext,"Restrictions");
 boolean publicDomain=lic.matches("(?i)CC0( 1\\.0)?|Public domain");
 boolean accepted=publicDomain||lic.matches("(?i)CC BY(-SA)? [0-9.]+( [a-z]{2})?")||java.util.Arrays.asList("Attribution","GODL-India","OGL 3","OGL-om 1.0","European Parliament").contains(lic);
 String attribution=metaVal(ext,"Attribution");if(!attribution.isEmpty())author=attribution;
 String source=commonsHttps(info.optString("descriptionurl"),"commons.wikimedia.org");
 if(source.isEmpty()){String canonical=filePage.optString("title");if(!canonical.startsWith("File:"))throw new IOException("source");source="https://commons.wikimedia.org/wiki/"+enc(canonical.replace(' ','_')).replace("+","%20");}
 if(lic.equals("Attribution")&&licUrl.isEmpty())licUrl=source;
 if(!accepted||!editorialRestrictions(restr)||(!publicDomain&&(author.isEmpty()||licUrl.isEmpty())))throw new IOException("license");
 String thumbUrl=commonsHttps(info.optString("thumburl"),"upload.wikimedia.org"),originalUrl=commonsHttps(info.optString("url"),"upload.wikimedia.org");byte[] input=null;
 if(!thumbUrl.isEmpty()){try{input=catalogHttp(thumbUrl,10000000,true);}catch(Exception ex){if(System.currentTimeMillis()<portraitBackoffUntil)throw ex;}}
 if(input==null&&!originalUrl.isEmpty()&&!originalUrl.equals(thumbUrl))input=catalogHttp(originalUrl,25000000,true);
 if(input==null)throw new IOException("photo URL unavailable");
 byte[] full=jpgResize(input,1200),tiny=jpgResize(input,160);
 JSONObject m=new JSONObject();m.put("author",author.length()>180?author.substring(0,180):author).put("license",lic).put("licenseUrl",licUrl).put("source",source).put("qid",qid).put("restrictions",restr);writeAtomic(large,full);writeAtomic(small,tiny);writeAtomic(metadata,m.toString().getBytes(StandardCharsets.UTF_8));
 }
 JSONObject m=new JSONObject(new String(readSmall(metadata,100000),StandardCharsets.UTF_8));m.put("data","data:image/jpeg;base64,"+Base64.encodeToString(readSmall(thumb?small:large,10000000),Base64.NO_WRAP));return m;
}

private final Object localLibraryLock=new Object();
private File localLibraryDir()throws IOException{File d=new File(getFilesDir(),"midan-library-v2");if(!d.exists()&&!d.mkdirs())throw new IOException("storage");return d;}
private boolean validLocalAsset(String id){return id!=null&&id.matches("[a-f0-9]{32}");}
private byte[] atomicRead(File file,int max)throws Exception{android.util.AtomicFile a=new android.util.AtomicFile(file);try(FileInputStream in=a.openRead()){ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1){if(out.size()+n>max)throw new IOException("index too large");out.write(b,0,n);}return out.toByteArray();}}
private String saveLocalIndex(String json,boolean migrating)throws Exception{
 File dir=localLibraryDir(),index=new File(dir,"index.json");org.json.JSONArray input=new org.json.JSONArray(json),out=new org.json.JSONArray();java.util.HashSet<String> ids=new java.util.HashSet<>(),keep=new java.util.HashSet<>();java.util.ArrayList<File> created=new java.util.ArrayList<>();
 try{
 for(int i=0;i<input.length();i++){
 JSONObject e=new JSONObject(input.getJSONObject(i).toString());String id=e.getString("id"),name=e.getString("name");if(id.length()>160||id.isEmpty()||!ids.add(id)||name.trim().isEmpty()||name.length()>120)throw new IOException("record");
 String key=e.optString("localAsset");String data=e.optString("data");
 if(!data.isEmpty()){
 String prefix="data:image/jpeg;base64,";if(!data.startsWith(prefix)||data.length()>8000000)throw new IOException("image size");
 byte[] raw=Base64.decode(data.substring(prefix.length()),Base64.DEFAULT);if(raw.length>6000000)throw new IOException("image size");
 byte[] full=jpgResize(raw,2400),thumb=jpgResize(raw,240);key=java.util.UUID.randomUUID().toString().replace("-","");
 File original=new File(dir,key+".jpg"),small=new File(dir,key+"-thumb.jpg");created.add(original);created.add(small);writeAtomic(original,full);writeAtomic(small,thumb);
 }else if(!validLocalAsset(key)||!new File(dir,key+".jpg").isFile()||!new File(dir,key+"-thumb.jpg").isFile())throw new IOException("missing photo");
 e.remove("data");e.put("localAsset",key);keep.add(key);out.put(e);
 }
 byte[] bytes=out.toString().getBytes(StandardCharsets.UTF_8);if(bytes.length>25000000)throw new IOException("metadata size");writeAtomic(index,bytes);
 File[] old=dir.listFiles();if(old!=null)for(File file:old){String n=file.getName();if(n.matches("[a-f0-9]{32}(-thumb)?\\.jpg")&&!keep.contains(n.substring(0,32)))file.delete();}
 return out.toString();
 }catch(Exception ex){for(File file:created)file.delete();throw ex;}
}
private String loadLocalIndex()throws Exception{
 File dir=localLibraryDir(),idx=new File(dir,"index.json");
 if(idx.exists()||new File(dir,"index.json.bak").exists())return new org.json.JSONArray(new String(atomicRead(idx,25000000),StandardCharsets.UTF_8)).toString();
 File legacy=new File(getFilesDir(),"midan-library.json");
 if(legacy.exists()||new File(getFilesDir(),"midan-library.json.bak").exists())return saveLocalIndex(new String(atomicRead(legacy,25000000),StandardCharsets.UTF_8),true);
 return "[]";
}
private class Native {
@JavascriptInterface public String libraryLoadV2(){synchronized(localLibraryLock){try{return loadLocalIndex();}catch(Exception e){return null;}}}
@JavascriptInterface public String libraryStoreV2(String json){synchronized(localLibraryLock){try{if(json==null||json.length()>33000000)return null;loadLocalIndex();return saveLocalIndex(json,false);}catch(Exception e){return null;}}}
@JavascriptInterface public String libraryReadPhoto(String key,boolean thumb){synchronized(localLibraryLock){try{if(!validLocalAsset(key))return "";File f=new File(localLibraryDir(),key+(thumb?"-thumb":"")+".jpg");return "data:image/jpeg;base64,"+Base64.encodeToString(readSmall(f,6000000),Base64.NO_WRAP);}catch(Exception e){return "";}}}

@JavascriptInterface public String catalogAsset(String id,boolean thumb){if(id==null||!id.matches("[pb][0-9]{3,5}(-v[0-9]{1,3})?"))return "";try(InputStream in=getAssets().open("portraits/"+id+(thumb?"-thumb":"")+".jpg")){return "data:image/jpeg;base64,"+Base64.encodeToString(readImage(in),Base64.NO_WRAP);}catch(Exception e){return "";}}
@JavascriptInterface public void catalogPhoto(String req,String id,String title,boolean thumb){if(req==null||!req.matches("[0-9]{1,16}")||id==null||!id.matches("p[0-9]{3,5}")||title==null||title.isEmpty()||title.length()>200)return;catalogWorker.execute(()->{JSONObject result=new JSONObject();try{result.put("ok",true).put("data",resolvePortrait(title,thumb));}catch(Exception e){try{result.put("ok",false).put("error","photo unavailable");}catch(Exception ignored){}}libraryResult(req,result);});}

@JavascriptInterface public String libraryLoad(){File f=new File(getFilesDir(),"midan-library.json");if(!f.isFile()||f.length()>20000000)return "[]";try(InputStream in=new FileInputStream(f)){ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1){if(out.size()+n>20000000)return "[]";out.write(b,0,n);}return new String(out.toByteArray(),StandardCharsets.UTF_8);}catch(Exception e){return "[]";}}
@JavascriptInterface public boolean libraryStore(String json){if(json==null||json.length()>20000000)return false;android.util.AtomicFile f=new android.util.AtomicFile(new File(getFilesDir(),"midan-library.json"));FileOutputStream stream=null;try{new org.json.JSONArray(json);stream=f.startWrite();stream.write(json.getBytes(StandardCharsets.UTF_8));f.finishWrite(stream);return true;}catch(Exception e){if(stream!=null)f.failWrite(stream);return false;}}
@JavascriptInterface public void libraryPhoto(String id,String entry){if(id==null||!id.matches("[0-9]{1,16}"))return;String title=publicPhotoTitle(entry);if(title==null)return;libraryWorker.execute(()->{JSONObject result=new JSONObject();try{byte[] b=getPublicPhoto(title);result.put("ok",true).put("data","data:image/jpeg;base64,"+Base64.encodeToString(b,Base64.NO_WRAP));}catch(Exception e){try{result.put("ok",false).put("error","photo unavailable");}catch(Exception ignored){}}libraryResult(id,result);});}

@JavascriptInterface public void rewrite(String id,String key,String payload){
if(id==null||!id.matches("[0-9]{1,16}")||key==null||key.length()>512||payload==null||payload.length()>40000)return;
aiWorker.execute(()->{HttpsURLConnection connection=null;JSONObject result=new JSONObject();try{
connection=(HttpsURLConnection)new URL("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent").openConnection();connection.setInstanceFollowRedirects(false);connection.setConnectTimeout(12000);connection.setReadTimeout(30000);connection.setRequestMethod("POST");connection.setRequestProperty("Content-Type","application/json");connection.setRequestProperty("x-goog-api-key",key);connection.setDoOutput(true);byte[] body=payload.getBytes(StandardCharsets.UTF_8);connection.setFixedLengthStreamingMode(body.length);try(OutputStream out=connection.getOutputStream()){out.write(body);}
int code=connection.getResponseCode();if(code!=200){result.put("ok",false).put("error","HTTP "+code);}else{ByteArrayOutputStream data=new ByteArrayOutputStream();try(InputStream in=connection.getInputStream()){byte[] b=new byte[4096];int n;while((n=in.read(b))!=-1){if(data.size()+n>1000000)throw new IOException("response limit");data.write(b,0,n);}}result.put("ok",true).put("data",new JSONObject(new String(data.toByteArray(),StandardCharsets.UTF_8)));}
}catch(Exception e){try{result.put("ok",false).put("error","network");}catch(Exception ignored){}}finally{if(connection!=null)connection.disconnect();}aiResult(id,result);});}
@JavascriptInterface public void copy(String text){runOnUiThread(()->{android.content.ClipboardManager c=(android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE);c.setPrimaryClip(ClipData.newPlainText("ميدان الخبر",text));});}
@JavascriptInterface public void save(String data,String filename){worker.execute(()->{Uri uri=null;ContentResolver cr=getContentResolver();try{byte[] b=png(data);ContentValues cv=new ContentValues();cv.put(MediaStore.Images.Media.DISPLAY_NAME,name(filename));cv.put(MediaStore.Images.Media.MIME_TYPE,"image/png");cv.put(MediaStore.Images.Media.RELATIVE_PATH,"Pictures/Midan Studio");cv.put(MediaStore.Images.Media.IS_PENDING,1);uri=cr.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,cv);if(uri==null)throw new IOException("insert");try(OutputStream out=cr.openOutputStream(uri)){if(out==null)throw new IOException("output");out.write(b);}cv.clear();cv.put(MediaStore.Images.Media.IS_PENDING,0);cr.update(uri,cv,null,null);notice("تم حفظ الصورة في معرض الهاتف");}catch(Exception e){if(uri!=null)try{cr.delete(uri,null,null);}catch(Exception ignored){}notice("تعذر حفظ الصورة");}});}
@JavascriptInterface public void share(String data,String filename,String text){worker.execute(()->{try{File dir=new File(getCacheDir(),"share");if(!dir.exists()&&!dir.mkdirs())throw new IOException("cache");File[] old=dir.listFiles();if(old!=null)for(File f:old)if(System.currentTimeMillis()-f.lastModified()>86400000L)f.delete();String n=name(filename);File f=new File(dir,n);try(FileOutputStream out=new FileOutputStream(f)){out.write(png(data));}Uri uri=Uri.parse("content://com.midanalkhabar.studio.share/"+n);runOnUiThread(()->{Intent i=new Intent(Intent.ACTION_SEND);i.setType("image/png");i.putExtra(Intent.EXTRA_STREAM,uri);i.putExtra(Intent.EXTRA_TEXT,text);i.setClipData(ClipData.newRawUri("Midan News",uri));i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);try{startActivity(Intent.createChooser(i,"مشاركة الخبر"));}catch(Exception e){notice("تعذرت المشاركة");}});}catch(Exception e){notice("تعذرت المشاركة");}});}
}
@Override protected void onDestroy(){if(pending!=null){pending.onReceiveValue(null);pending=null;}worker.shutdown();aiWorker.shutdownNow();libraryWorker.shutdownNow();catalogWorker.shutdownNow();if(web!=null){web.removeJavascriptInterface("MidanNative");web.destroy();}super.onDestroy();}
}