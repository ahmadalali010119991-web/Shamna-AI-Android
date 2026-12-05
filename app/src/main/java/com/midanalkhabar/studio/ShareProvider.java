package com.midanalkhabar.studio;
import android.content.*;import android.database.Cursor;import android.database.MatrixCursor;import android.net.Uri;import android.os.ParcelFileDescriptor;import android.provider.OpenableColumns;import java.io.*;
public class ShareProvider extends ContentProvider{
@Override public boolean onCreate(){return true;}
private File file(Uri u)throws FileNotFoundException{String n=u.getLastPathSegment();if(u.getPathSegments().size()!=1||n==null||!n.matches("Midan-News-[A-Za-z0-9-]+\\.png"))throw new FileNotFoundException();File f=new File(new File(getContext().getCacheDir(),"share"),n);if(!f.isFile())throw new FileNotFoundException();return f;}
@Override public ParcelFileDescriptor openFile(Uri u,String mode)throws FileNotFoundException{if(!"r".equals(mode))throw new FileNotFoundException();return ParcelFileDescriptor.open(file(u),ParcelFileDescriptor.MODE_READ_ONLY);}
@Override public String getType(Uri u){return "image/png";}
@Override public Cursor query(Uri u,String[] p,String s,String[] args,String sort){String[] columns=p!=null?p:new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};MatrixCursor c=new MatrixCursor(columns);try{File f=file(u);Object[] row=new Object[columns.length];for(int i=0;i<columns.length;i++){if(OpenableColumns.DISPLAY_NAME.equals(columns[i]))row[i]=f.getName();else if(OpenableColumns.SIZE.equals(columns[i]))row[i]=f.length();}c.addRow(row);}catch(FileNotFoundException ignored){}return c;}
@Override public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}@Override public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}@Override public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
}