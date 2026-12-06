"""Run with: python3 android-updater/test_release_center_qa.py /path/to/org.json.jar
Requires Java 21. Uses the real parsing method and no network or production sends.
"""
import re
import subprocess
import sys
import tempfile
from pathlib import Path

source = Path(__file__).with_name("ShamnaUpdateManager.java").read_text()
constants = "\n".join(re.findall(r"^    private static final String QA_.*;$", source, re.M))
start = source.index("    private static Release parseQaCenterRelease")
end = source.index("\n    /**", start)
program = 'import org.json.JSONObject;\nimport java.nio.file.*;\npublic class Probe {\n__CONSTANTS__\nstatic class Release { long code,size; String version,sha256,apkUrl,message; }\n__PARSER__\nstatic void eq(boolean v,String m){if(!v)throw new AssertionError(m);}\npublic static void main(String[] args) throws Exception {\n var live=new JSONObject().put("available",true).put("app","shamna").put("package",QA_PACKAGE).put("versionCode",8).put("version","1.7").put("size",378517).put("sha256","b".repeat(64)).put("url",QA_RELEASE_ORIGIN+"/download/shamna");\n eq(parseQaCenterRelease(live,8)==null,"never reoffer the current release");\n eq(parseQaCenterRelease(live,7)!=null,"verified center fields accepted by older build");\n var m=new JSONObject(live.toString()).put("versionCode",9).put("version","1.8");\n eq(parseQaCenterRelease(m,8).code==9,"new version accepted");\n Object[][] invalid={{"app","midan"},{"package","com.shamna.ai"},{"url",QA_RELEASE_ORIGIN+"/download/midan"},{"url",QA_RELEASE_ORIGIN+"/download/shamna?redirect=1"},{"url","https://example.test/download/shamna"},{"sha256","bad"},{"size",0},{"versionCode",9.5},{"versionCode","9"},{"available",false}};\n for(Object[] entry:invalid) eq(parseQaCenterRelease(new JSONObject(m.toString()).put((String)entry[0],entry[1]),8)==null,entry[0].toString());\n System.out.println("PASS: "+(invalid.length+3)+" QA manifest contract cases.");\n}\n}\n'
with tempfile.TemporaryDirectory() as work:
    java = Path(work) / "Probe.java"
    java.write_text(program.replace("__CONSTANTS__", constants).replace("__PARSER__", source[start:end]))
    subprocess.run(["java", "--class-path", str(Path(sys.argv[1]).resolve()), str(java)], check=True)
