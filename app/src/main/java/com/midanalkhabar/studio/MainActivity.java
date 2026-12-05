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
@Override public void onCreate(Bundle state){
super.onCreate(state);getWindow().setStatusBarColor(Color.rgb(8,21,34));getWindow().setNavigationBarColor(Color.rgb(8,21,34));
web=new WebView(this);web.setBackgroundColor(Color.rgb(8,21,34));WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(true);s.setAllowFileAccessFromFileURLs(false);s.setAllowUniversalAccessFromFileURLs(false);s.setBlockNetworkLoads(true);s.setJavaScriptCanOpenWindowsAutomatically(false);
web.addJavascriptInterface(new Native(),"MidanNative");
web.setWebViewClient(new WebViewClient(){@Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest request){return !HOME.equals(request.getUrl().toString());}@Override public boolean shouldOverrideUrlLoading(WebView w,String url){return !HOME.equals(url);}});
web.setWebChromeClient(new WebChromeClient(){@Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> callback,FileChooserParams params){if(pending!=null)pending.onReceiveValue(null);pending=callback;Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("image/*");try{startActivityForResult(i,PICK);}catch(ActivityNotFoundException e){pending.onReceiveValue(null);pending=null;notice("تعذر فتح معرض الصور");}return true;}});
setContentView(web);web.loadUrl(HOME);}
@Override protected void onActivityResult(int requestCode,int resultCode,Intent data){super.onActivityResult(requestCode,resultCode,data);if(requestCode==PICK&&pending!=null){pending.onReceiveValue(resultCode==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);pending=null;}}
private void notice(String t){runOnUiThread(()->Toast.makeText(this,t,Toast.LENGTH_LONG).show());}
private static byte[] png(String s)throws IOException{final String prefix="data:image/png;base64,";if(s==null||!s.startsWith(prefix)||s.length()>48_000_000)throw new IOException("invalid PNG");byte[] b=Base64.decode(s.substring(prefix.length()),Base64.DEFAULT);if(b.length<8||(b[0]&255)!=137||b[1]!=80||b[2]!=78||b[3]!=71)throw new IOException("invalid PNG header");return b;}
private static String name(String n){return n!=null&&n.matches("Midan-News-[A-Za-z0-9-]+\\.png")?n:"Midan-News-"+System.currentTimeMillis()+".png";}
private void aiResult(String id,JSONObject result){runOnUiThread(()->{if(web!=null&&!isFinishing()&&!isDestroyed())web.evaluateJavascript("window.midanAIResult("+JSONObject.quote(id)+","+result.toString()+")",null);});}
private class Native {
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
@Override protected void onDestroy(){if(pending!=null){pending.onReceiveValue(null);pending=null;}worker.shutdown();aiWorker.shutdownNow();if(web!=null){web.removeJavascriptInterface("MidanNative");web.destroy();}super.onDestroy();}
}