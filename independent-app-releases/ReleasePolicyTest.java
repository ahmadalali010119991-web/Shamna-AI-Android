package com.midanalkhabar.app;
final class ReleasePolicyTest {
  static int checks;
  static void eq(int expected,int actual){checks++;if(expected!=actual)throw new AssertionError(expected+" != "+actual);}
  static ReleasePolicy.Candidate c(int v,String s){return new ReleasePolicy.Candidate(v,s.repeat(64));}
  public static void main(String[] args){
    eq(1,ReleasePolicy.choose(17,c(18,"a"),null));
    eq(2,ReleasePolicy.choose(17,null,c(18,"a")));
    eq(2,ReleasePolicy.choose(17,c(18,"a"),c(19,"b")));
    eq(1,ReleasePolicy.choose(17,c(19,"b"),c(18,"a")));
    eq(1,ReleasePolicy.choose(17,c(18,"a"),c(18,"A")));
    eq(-1,ReleasePolicy.choose(17,c(18,"a"),c(18,"b")));
    eq(0,ReleasePolicy.choose(17,c(17,"a"),c(16,"b")));
    eq(0,ReleasePolicy.choose(17,null,c(16,"a")));
    eq(0,ReleasePolicy.choose(17,null,null));
    try{c(0,"a");throw new AssertionError("accepted zero version");}catch(IllegalArgumentException ex){checks++;}
    try{new ReleasePolicy.Candidate(18,"not-a-hash");throw new AssertionError("accepted invalid hash");}catch(IllegalArgumentException ex){checks++;}
    System.out.println("PASS: "+checks+" release policy checks");
  }
}
