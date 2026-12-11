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
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
public class MainActivity extends Activity {
private static final String HOME="file:///android_asset/index.html";
private static final int PICK=400;
private ValueCallback<Uri[]> pending;
private WebView web;
private final ExecutorService worker=Executors.newSingleThreadExecutor();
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
private static byte[] readImage(InputStream in)throws IOException{ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[8192];int n;while((n=in.read(buf))!=-1){if(out.size()+n>10000000)throw new IOException("too large");out.write(buf,0,n);}return out.toByteArray();}

private byte[] jpgResize(byte[] input,int side)throws Exception{android.graphics.BitmapFactory.Options o=new android.graphics.BitmapFactory.Options();o.inJustDecodeBounds=true;android.graphics.BitmapFactory.decodeByteArray(input,0,input.length,o);if(o.outWidth<=0||o.outHeight<=0||((long)o.outWidth*o.outHeight)>50000000L)throw new IOException("dimensions");o.inJustDecodeBounds=false;o.inSampleSize=Math.max(1,Math.min(o.outWidth,o.outHeight)/side);android.graphics.Bitmap b=android.graphics.BitmapFactory.decodeByteArray(input,0,input.length,o);if(b==null)throw new IOException("decode");float scale=Math.min(1f,(float)side/Math.max(b.getWidth(),b.getHeight()));android.graphics.Bitmap r=android.graphics.Bitmap.createScaledBitmap(b,Math.max(1,Math.round(b.getWidth()*scale)),Math.max(1,Math.round(b.getHeight()*scale)),true);ByteArrayOutputStream out=new ByteArrayOutputStream();r.compress(android.graphics.Bitmap.CompressFormat.JPEG,86,out);if(r!=b)r.recycle();b.recycle();return out.toByteArray();}
private byte[] readSmall(File f,int max)throws Exception{try(InputStream in=new FileInputStream(f)){ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1){if(out.size()+n>max)throw new IOException("size");out.write(b,0,n);}return out.toByteArray();}}
private void writeAtomic(File f,byte[] b)throws Exception{android.util.AtomicFile a=new android.util.AtomicFile(f);FileOutputStream stream=a.startWrite();try{stream.write(b);a.finishWrite(stream);}catch(Exception e){a.failWrite(stream);throw e;}}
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

@JavascriptInterface public String catalogAsset(String id,boolean thumb){if(id==null||!id.matches("[pb][0-9]{3,5}(-[a-z0-9]{1,16}){0,4}"))return "";try(InputStream in=getAssets().open("portraits/"+id+(thumb?"-thumb":"")+".jpg")){return "data:image/jpeg;base64,"+Base64.encodeToString(readImage(in),Base64.NO_WRAP);}catch(Exception e){return "";}}
@JavascriptInterface public String libraryLoad(){File f=new File(getFilesDir(),"midan-library.json");if(!f.isFile()||f.length()>20000000)return "[]";try(InputStream in=new FileInputStream(f)){ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1){if(out.size()+n>20000000)return "[]";out.write(b,0,n);}return new String(out.toByteArray(),StandardCharsets.UTF_8);}catch(Exception e){return "[]";}}
@JavascriptInterface public boolean libraryStore(String json){if(json==null||json.length()>20000000)return false;android.util.AtomicFile f=new android.util.AtomicFile(new File(getFilesDir(),"midan-library.json"));FileOutputStream stream=null;try{new org.json.JSONArray(json);stream=f.startWrite();stream.write(json.getBytes(StandardCharsets.UTF_8));f.finishWrite(stream);return true;}catch(Exception e){if(stream!=null)f.failWrite(stream);return false;}}
@JavascriptInterface public void copy(String text){runOnUiThread(()->{android.content.ClipboardManager c=(android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE);c.setPrimaryClip(ClipData.newPlainText("ميدان الخبر",text));});}
@JavascriptInterface public void save(String data,String filename){worker.execute(()->{Uri uri=null;ContentResolver cr=getContentResolver();try{byte[] b=png(data);ContentValues cv=new ContentValues();cv.put(MediaStore.Images.Media.DISPLAY_NAME,name(filename));cv.put(MediaStore.Images.Media.MIME_TYPE,"image/png");cv.put(MediaStore.Images.Media.RELATIVE_PATH,"Pictures/Midan Studio");cv.put(MediaStore.Images.Media.IS_PENDING,1);uri=cr.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,cv);if(uri==null)throw new IOException("insert");try(OutputStream out=cr.openOutputStream(uri)){if(out==null)throw new IOException("output");out.write(b);}cv.clear();cv.put(MediaStore.Images.Media.IS_PENDING,0);cr.update(uri,cv,null,null);notice("تم حفظ الصورة في معرض الهاتف");}catch(Exception e){if(uri!=null)try{cr.delete(uri,null,null);}catch(Exception ignored){}notice("تعذر حفظ الصورة");}});}
@JavascriptInterface public void share(String data,String filename,String text){worker.execute(()->{try{File dir=new File(getCacheDir(),"share");if(!dir.exists()&&!dir.mkdirs())throw new IOException("cache");File[] old=dir.listFiles();if(old!=null)for(File f:old)if(System.currentTimeMillis()-f.lastModified()>86400000L)f.delete();String n=name(filename);File f=new File(dir,n);try(FileOutputStream out=new FileOutputStream(f)){out.write(png(data));}Uri uri=Uri.parse("content://com.midanalkhabar.studio.share/"+n);runOnUiThread(()->{Intent i=new Intent(Intent.ACTION_SEND);i.setType("image/png");i.putExtra(Intent.EXTRA_STREAM,uri);i.putExtra(Intent.EXTRA_TEXT,text);i.setClipData(ClipData.newRawUri("Midan News",uri));i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);try{startActivity(Intent.createChooser(i,"مشاركة الخبر"));}catch(Exception e){notice("تعذرت المشاركة");}});}catch(Exception e){notice("تعذرت المشاركة");}});}
}
@Override protected void onDestroy(){if(pending!=null){pending.onReceiveValue(null);pending=null;}worker.shutdown();if(web!=null){web.removeJavascriptInterface("MidanNative");web.destroy();}super.onDestroy();}
}