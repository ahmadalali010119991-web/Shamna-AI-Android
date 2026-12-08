package com.midanalkhabar.studio;
import android.app.Instrumentation;
import android.app.Activity;
import android.os.Bundle;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.lang.reflect.*;
import java.nio.charset.StandardCharsets;

public class LibraryMigrationTest extends Instrumentation {
 @Override public void onCreate(Bundle args){super.onCreate(args);start();}
 @Override public void onStart(){Bundle out=new Bundle();try{testMigrationGrowthAndAtomicFailure();out.putString("stream","\nOK (1 test)\nNative migration, 107 records, invalid write rollback and file deletion verified.\n");finish(Activity.RESULT_OK,out);}catch(Throwable e){out.putString("stream",android.util.Log.getStackTraceString(e));finish(Activity.RESULT_CANCELED,out);}}
 private void assertTrue(boolean b){if(!b)throw new AssertionError("expected true");}
 private void assertFalse(boolean b){assertTrue(!b);}
 private void assertEquals(Object a,Object b){if(a instanceof Number&&b instanceof Number){if(((Number)a).longValue()==((Number)b).longValue())return;}else if(java.util.Objects.equals(a,b))return;throw new AssertionError("expected "+a+" got "+b);}
 private void assertNull(Object o){assertTrue(o==null);}
 private void assertNotNull(Object o){assertTrue(o!=null);}

 private String jpg() throws Exception {
  Bitmap b=Bitmap.createBitmap(96,128,Bitmap.Config.ARGB_8888);
  b.eraseColor(0xff174a72); ByteArrayOutputStream o=new ByteArrayOutputStream();
  b.compress(Bitmap.CompressFormat.JPEG,90,o);b.recycle();
  return "data:image/jpeg;base64,"+Base64.encodeToString(o.toByteArray(),Base64.NO_WRAP);
 }
 private JSONObject row(String id,String data)throws Exception {
  return new JSONObject().put("id",id).put("name","اسم "+id).put("country","سورية").put("category","person").put("data",data);
 }
 private Object call(Object o,String name,Class<?>[] types,Object... args)throws Exception {
  Method m=o.getClass().getDeclaredMethod(name,types);m.setAccessible(true);return m.invoke(o,args);
 }
 public void testMigrationGrowthAndAtomicFailure()throws Exception{
  Context ctx=getTargetContext();
  File legacy=new File(ctx.getFilesDir(),"midan-library.json");
  assertFalse(new File(ctx.getFilesDir(),"midan-library-v2/index.json").exists());
  String data=jpg();JSONArray seed=new JSONArray();seed.put(row("old-1",data));seed.put(row("old-2",data));
  byte[] original=seed.toString().getBytes(StandardCharsets.UTF_8);
  try(FileOutputStream s=new FileOutputStream(legacy)){s.write(original);}
  Intent intent=new Intent(ctx,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
  MainActivity activity=(MainActivity)startActivitySync(intent);
  try {
   Class<?> clazz=Class.forName("com.midanalkhabar.studio.MainActivity$Native");Constructor<?> ctor=clazz.getDeclaredConstructor(MainActivity.class);ctor.setAccessible(true);Object bridge=ctor.newInstance(activity);
   Class<?>[] assetArgs={String.class,boolean.class};
   for(boolean thumb:new boolean[]{false,true}){
    String portrait=(String)call(bridge,"catalogAsset",assetArgs,"p007-london-2016",thumb);
    assertTrue(portrait.startsWith("data:image/jpeg;base64,"));
    byte[] bytes=Base64.decode(portrait.substring(portrait.indexOf(',')+1),Base64.DEFAULT);
    Bitmap bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.length);assertNotNull(bitmap);
    assertEquals(thumb?320:1920,bitmap.getHeight());bitmap.recycle();
   }
   assertEquals("",call(bridge,"catalogAsset",assetArgs,"../p007-london-2016",false));
   JSONArray migrated=new JSONArray((String)call(bridge,"libraryLoadV2",new Class<?>[0]));
   assertEquals(2,migrated.length());assertTrue(legacy.isFile());assertEquals(original.length,legacy.length());assertFalse(migrated.getJSONObject(0).has("data"));
   String asset=migrated.getJSONObject(0).getString("localAsset");
   String photo=(String)call(bridge,"libraryReadPhoto",new Class<?>[]{String.class,boolean.class},asset,false);
   byte[] raw=Base64.decode(photo.substring(photo.indexOf(',')+1),Base64.DEFAULT);Bitmap decoded=BitmapFactory.decodeByteArray(raw,0,raw.length);assertNotNull(decoded);assertEquals(96,decoded.getWidth());decoded.recycle();
   for(int i=0;i<105;i++)migrated.put(row("new-"+i,data));
   String saved=(String)call(bridge,"libraryStoreV2",new Class<?>[]{String.class},migrated.toString());assertNotNull(saved);JSONArray bigger=new JSONArray(saved);assertEquals(107,bigger.length());assertFalse(bigger.getJSONObject(106).has("data"));
   JSONArray bad=new JSONArray(saved);bad.getJSONObject(0).put("localAsset","../../invalid");assertNull(call(bridge,"libraryStoreV2",new Class<?>[]{String.class},bad.toString()));
   assertEquals(saved,(String)call(bridge,"libraryLoadV2",new Class<?>[0]));
   String key=bigger.getJSONObject(106).getString("localAsset");assertTrue(new File(ctx.getFilesDir(),"midan-library-v2/"+key+".jpg").isFile());
   bigger.remove(106);assertNotNull(call(bridge,"libraryStoreV2",new Class<?>[]{String.class},bigger.toString()));assertFalse(new File(ctx.getFilesDir(),"midan-library-v2/"+key+".jpg").exists());
   assertEquals(106,new JSONArray((String)call(bridge,"libraryLoadV2",new Class<?>[0])).length());
  } finally {runOnMainSync(()->activity.finish());}
 }
}