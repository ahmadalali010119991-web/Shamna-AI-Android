import unittest
from depicts_evidence import depicts_ids,exact_depiction
def claim(q,rank='normal'):
 return {'rank':rank,'mainsnak':{'datavalue':{'value':{'id':q,'entity-type':'item'}}}}
class DepictsTest(unittest.TestCase):
 def test_exact(self):
  e={'statements':{'P180':[claim('Q123'),claim('Q1234')]}}
  self.assertTrue(exact_depiction(e,'Q123'));self.assertFalse(exact_depiction(e,'Q12'))
 def test_deprecated(self):
  self.assertFalse(exact_depiction({'claims':{'P180':[claim('Q123','deprecated')]}},'Q123'))
 def test_not_depicts(self):
  self.assertFalse(exact_depiction({'claims':{'P921':[claim('Q123')]}},'Q123'))
 def test_numeric(self):
  self.assertEqual(depicts_ids({'statements':{'P180':[{'mainsnak':{'datavalue':{'value':{'numeric-id':123,'entity-type':'item'}}}}]}}),{'Q123'})
 def test_missing(self):
  self.assertEqual(depicts_ids({}),set())
 def test_empty_statements_array(self):
  self.assertEqual(depicts_ids({'statements':[]}),set())
 def test_bad_values(self):
  self.assertEqual(depicts_ids({'statements':{'P180':[None,{'mainsnak':None},{'mainsnak':{'datavalue':None}}]}}),set())
 def test_unknown_snak(self):
  self.assertFalse(exact_depiction({'statements':{'P180':[{'mainsnak':{'snaktype':'somevalue'}}]}},'Q123'))

# Test the actual production functions without launching network retrieval.
import ast, pathlib, io, types, urllib.parse
from collections import Counter
from unittest.mock import Mock
def isolated_function(name, namespace):
 source=pathlib.Path(__file__).with_name('editorial_depicts.py').read_text()
 tree=ast.parse(source)
 node=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name==name)
 exec(compile(ast.Module(body=[node],type_ignores=[]),'<production function>','exec'),namespace)
 return namespace[name]
class CatalogRetryTest(unittest.TestCase):
 def search(self, structured_error=False, text_error=False, category_error=False):
  e={'id':'p001','title':'Example Person','name':'Example Person'}
  structured={'source':'structured','kind':'formal','sourceEvidence':'commons-depicts-statement'}
  named={'source':'named','kind':'meeting'}
  def getpages(**kw):
   if kw['generator']=='categorymembers':
    if category_error:raise OSError('category unavailable')
    return []
   if text_error:raise OSError('search unavailable')
   return [named]
  lookup=Mock(side_effect=OSError('structured unavailable')) if structured_error else Mock(return_value=[structured])
  env=dict(groups={'p001':{'variants':[]}},canonical_labels={},categories={'p001':'Example Person'},structured_candidates=lookup,stop=lambda:False,getpages=getpages,evidence_for=lambda p,n:('exact','Example Person'),metadata=lambda p:dict(p),attempted=set())
  return isolated_function('candidates',env)(e,0)
 def test_partial_text_preserves_structured(self):
  rows,complete=self.search(text_error=True)
  self.assertEqual([x['source'] for x in rows],['structured'])
  self.assertFalse(complete)
 def test_partial_structured_preserves_text(self):
  rows,complete=self.search(structured_error=True)
  self.assertEqual([x['source'] for x in rows],['named'])
  self.assertFalse(complete)
 def test_partial_category_keeps_other_results(self):
  rows,complete=self.search(category_error=True)
  self.assertEqual({x['source'] for x in rows},{'structured','named'})
  self.assertFalse(complete)
 def test_complete_search(self):
  rows,complete=self.search()
  self.assertEqual(len(rows),2)
  self.assertTrue(complete)
 def fallback(self, original_error):
  im=Mock(width=640,height=480)
  im.convert.return_value=im
  get=Mock(side_effect=[b'thumbnail',OSError('temporary connection')] if original_error else [b'thumbnail',b'original'])
  env=dict(download_count=0,limited=False,time=types.SimpleNamespace(monotonic=lambda:0),deadline=100,max_downloads=300,groups={'p001':{'variants':[]}},attempted=set(),stats=Counter(),details=[],urllib=urllib,io=io,get=get,Image=types.SimpleNamespace(open=lambda raw:im),ImageOps=types.SimpleNamespace(exif_transpose=lambda x:x),quality=lambda x,k:'resolution',source_conflict=lambda *a:False)
  isolated_function('add',env)({'id':'p001'},{'source':'exact-source','kind':'formal','urls':['https://upload.wikimedia.org/thumb','https://upload.wikimedia.org/original']})
  self.assertEqual(get.call_count,2)
  return [x['reason'] for x in env['details']]
 def test_thumbnail_failure_does_not_poison_transient_original(self):
  self.assertNotIn('resolution',self.fallback(True))
 def test_original_low_resolution_is_definitive(self):
  self.assertEqual(self.fallback(False),['resolution'])


class SoloScreenTest(unittest.TestCase):
 def screen(self, count, profile=False, kind='meeting', bounds=(250,150,200,200)):
  class FakeArray:
   shape=(1000,1000)
   def __getitem__(self,k):return self
  arr=FakeArray()
  im=Mock(size=(2000,2000))
  cv=types.SimpleNamespace(Laplacian=lambda *a:types.SimpleNamespace(var=lambda:100),CV_64F=0)
  faces=[bounds]*count
  env=dict(np=types.SimpleNamespace(array=lambda x:arr),cv2=cv,face=types.SimpleNamespace(detectMultiScale=lambda *a,**k:faces),distinct_profile=lambda *a:profile)
  return isolated_function('quality',env)(im,kind)
 def test_two_faces_rejected_in_all_contexts(self):
  for kind in ('meeting','field','statement','formal','general'):
   self.assertEqual(self.screen(2,kind=kind),'multiple people')
 def test_separate_profile_rejected(self):
  self.assertEqual(self.screen(1,profile=True),'multiple people')
 def test_single_frontal_passes_initial_screen(self):
  self.assertEqual(self.screen(1),'')
 def test_formal_close_up_not_mistaken_for_bad_framing(self):
  self.assertEqual(self.screen(1,kind='formal',bounds=(250,120,450,450)),'')
  self.assertEqual(self.screen(1,kind='meeting',bounds=(250,120,450,450)),'tight framing')
  self.assertEqual(self.screen(1,kind='formal',bounds=(0,120,450,450)),'tight framing')
  self.assertEqual(self.screen(2,kind='formal',bounds=(250,120,450,450)),'multiple people')
 def test_no_frontal_face_requires_review(self):
  self.assertEqual(self.screen(0),'no reliable face framing')


class PortraitSearchTest(unittest.TestCase):
 def test_dedicated_portrait_query_and_order(self):
  calls=[]
  def getpages(**kw):
   calls.append(kw)
   return []
  structured=[{'source':'meeting','kind':'meeting','sourceEvidence':'commons-depicts-statement'},{'source':'portrait','kind':'formal','sourceEvidence':'source-title'}]
  env=dict(groups={'p001':{'variants':[]}},canonical_labels={},categories={},structured_candidates=lambda *a:structured,stop=lambda:False,getpages=getpages,evidence_for=lambda *a:None,metadata=lambda p:p,attempted=set())
  rows,complete=isolated_function('candidates',env)({'id':'p001','title':'Example Person','name':'Example Person'},0)
  self.assertIn('"Example Person" portrait',calls[0]['gsrsearch'])
  self.assertEqual([x['source'] for x in rows],['portrait','meeting'])
  self.assertTrue(complete)
 def test_headshot_classified_as_formal(self):
  import re
  classify=isolated_function('classify',dict(re=re))
  self.assertEqual(classify('Example Person headshot.jpg'),'formal')
  self.assertEqual(classify('Example_Person_official_photo.jpg'),'formal')


class PrimaryPortraitTest(unittest.TestCase):
 def test_primary_image_titles_reject_bad_and_deprecated_values(self):
  import re
  parse=isolated_function('primary_image_titles',dict(re=re))
  def entry(name,rank='normal',snaktype='value'):
   return dict(rank=rank,mainsnak=dict(snaktype=snaktype,datavalue=dict(value=name)))
  entity={'claims':{'P18':[entry('Official portrait.jpg'),entry('File:Official portrait.jpg'),entry('Old.jpg','deprecated'),entry('Missing.jpg',snaktype='novalue'),entry('Bad|title.jpg'),entry('Invalid.svg'),entry(None),None,entry('Other portrait.png')]}}
  self.assertEqual(parse(entity),['Official portrait.jpg','Other portrait.png'])
 def test_primary_image_titles_handle_empty_claims(self):
  import re
  parse=isolated_function('primary_image_titles',dict(re=re))
  for entity in ({},None,{'claims':[]},{'claims':{'P18':{}}}):
   self.assertEqual(parse(entity),[])


class CrossPersonSourceTest(unittest.TestCase):
 def test_source_file_reuse_across_distinct_people(self):
  import urllib.parse
  import re
  norm=lambda x:re.sub(r'\s+',' ',x.replace('_',' ')).strip().casefold()
  source_key=isolated_function('source_key',dict(urllib=urllib,norm=norm))
  groups={'p001':{'variants':[{'source':'https://commons.wikimedia.org/wiki/File:Official%20portrait.jpg'}]},'p002':{'variants':[]}}
  conflict=isolated_function('source_conflict',dict(source_key=source_key,groups=groups))
  self.assertTrue(conflict('p002','https://commons.wikimedia.org/wiki/File:Official_portrait.jpg'))
  self.assertFalse(conflict('p001','https://commons.wikimedia.org/wiki/File:Official_portrait.jpg'))
  self.assertFalse(conflict('p002','https://commons.wikimedia.org/wiki/File:Different_portrait.jpg'))


class CoveragePriorityTest(unittest.TestCase):
 def test_uncovered_people_first_syria_breaks_ties(self):
  seed=[{'id':'p001','country':'سورية'},{'id':'p002','country':'فرنسا'},{'id':'p003','country':'تركيا'},{'id':'p004','country':'ألمانيا'}]
  groups={k:{'variants':[{}]*n} for k,n in [('p001',2),('p002',4),('p003',0),('p004',1)]}
  rank=isolated_function('ranked',dict(seed=seed,groups=groups,priority=['سورية','تركيا','ألمانيا','فرنسا']))
  self.assertEqual([x['id'] for x in rank()],['p003','p004','p001','p002'])
  groups['p001']['variants']=[]
  self.assertEqual([x['id'] for x in rank()],['p001','p003','p004','p002'])
  groups['p001']['variants']=[{}]*5
  self.assertEqual([x['id'] for x in rank()],['p003','p004','p002','p001'])


class HistoricalMisattributionTest(unittest.TestCase):
 def setUp(self):
  import re
  norm=lambda s:re.sub(r'\s+',' ',s.replace('_',' ').replace('-',' ')).strip().casefold()
  risk=isolated_function('caption_risk',dict(re=re,norm=norm))
  self.eligible=isolated_function('eligible_caption',dict(re=re,norm=norm,caption_risk=risk,val=lambda m,k:m.get(k,{}).get('value','')))
 def page(self,title,desc='',date='2026'):
  return {'title':title,'imageinfo':[{'extmetadata':{'ImageDescription':{'value':desc},'DateTimeOriginal':{'value':date}}}]}
 def test_historical_engraving_even_with_recent_digitization(self):
  self.assertFalse(self.eligible(self.page('File:Portrait de Charles III Duc de Lorraine estampe.jpg')))
 def test_remote_participant_not_photographic_attribution(self):
  self.assertFalse(self.eligible(self.page('File:Salome Zourabichvili Talking to Emmanuel Macron.jpg')))
 def test_explicit_nonportrait_compositions(self):
  for title in ('File:Official group photo.jpg','File:Officials shaking hands.jpg','File:Photo de groupe.jpg','File:Gruppenfoto.jpg','File:Escultura do presidente.jpg','File:صورة جماعية.jpg'):
   self.assertFalse(self.eligible(self.page(title)),title)
 def test_individual_portrait_at_meeting_still_eligible(self):
  self.assertTrue(self.eligible(self.page('File:Minister speaks at bilateral meeting.jpg')))
 def test_explicit_historical_date(self):
  self.assertFalse(self.eligible(self.page('File:Portrait.jpg',date='1595')))
 def test_valid_camera_serial(self):
  self.assertTrue(self.eligible(self.page('File:Official portrait IMG 1935.jpg')))
 def test_in_person_description_not_blocked_by_generic_phrase(self):
  self.assertTrue(self.eligible(self.page('File:Official portrait.jpg',desc='The minister was talking to reporters in the press room.')))


class SubcategorySearchTest(unittest.TestCase):
 def test_bounded_recent_category_discovery(self):
  import re
  calls=[]
  rows=[{'title':'Category:Example Person in 2024'},{'title':'Category:Portraits of Example Person'},{'title':'Category:Example Person in 2026'},{'title':'Category:Unrelated memorabilia'}]
  def pages(**kw):
   calls.append(kw['gcmtitle'])
   return [{'source':kw['gcmtitle'],'kind':'formal'}]
  env=dict(re=re,norm=lambda s:s.casefold(),categories={'p001':'Example Person'},api=lambda *a,**k:{'query':{'categorymembers':rows}},getpages=pages,stop=lambda:False,evidence_for=lambda p,n:('exact','Example Person'),metadata=lambda p:dict(p),attempted=set())
  discover=isolated_function('subcategory_candidates',env)
  result,complete=discover({'id':'p001'},['Example Person'],5)
  self.assertEqual(calls,['Category:Portraits of Example Person','Category:Example Person in 2026'])
  self.assertEqual(len(result),2)
  self.assertTrue(complete)
  calls.clear()
  result,complete=discover({'id':'p001'},['Example Person'],6)
  self.assertEqual(calls,['Category:Example Person in 2024'])
  self.assertTrue(complete)


class BulkBatchTest(unittest.TestCase):
 def test_bounded_new_pages_and_exact_subject(self):
  calls=[]
  def pages(**kw):
   calls.append(kw)
   return [{'pageid':1,'title':'File:A.jpg'},{'pageid':2,'title':'File:B.jpg'}]
  def metadata(p,allow_source_crop=False):
   return dict(source=p['title'],kind='formal')
  def api(*args,**kw):
   return {'entities':{'M1':{'claims':{'P180':[claim('Q123')]}},'M2':{'claims':{'P180':[claim('Q123'),claim('Q124')]}}}}
  env=dict(person_qids={'p001':'Q123'},stop=lambda:False,getpages=pages,metadata=metadata,eligible_caption=lambda p:True,attempted=set(),api=api,exact_depiction=exact_depiction,depicts_ids=depicts_ids)
  f=isolated_function('structured_candidates',env)
  for phase in range(8,12):
   rows=f({'id':'p001','name':'Example'},phase)
   self.assertEqual(calls[-1]['gsroffset'],40*(phase-8))
   self.assertIn('haswbstatement:P180=Q123',calls[-1]['gsrsearch'])
   self.assertEqual([x['singleStructuredSubject'] for x in rows],[True,False])
 def test_stop_at_target_or_resource_limit(self):
  env=dict(limited=False,time=types.SimpleNamespace(monotonic=lambda:0),deadline=100,download_count=5,max_downloads=600,stats=Counter(new=99),target_new=100)
  stop=isolated_function('stop',env)
  self.assertFalse(stop())
  env['stats']['new']=100
  self.assertTrue(stop())
  env['stats']['new']=0
  env['download_count']=600
  self.assertTrue(stop())


class DatedArchiveTest(unittest.TestCase):
 def setUp(self):
  import re
  norm=lambda s:re.sub(r'\s+',' ',s.replace('_',' ').replace('-',' ')).strip().casefold()
  risk=isolated_function('caption_risk',dict(re=re,norm=norm))
  self.eligible=isolated_function('eligible_caption',dict(re=re,norm=norm,caption_risk=risk,val=lambda m,k:m.get(k,{}).get('value','')))
 def page(self,original='',upload='',title='File:Official portrait.jpg'):
  return {'title':title,'imageinfo':[{'extmetadata':{'DateTimeOriginal':{'value':original},'DateTime':{'value':upload},'ImageDescription':{'value':''}}}]}
 def test_explicit_older_capture_only_in_archive(self):
  self.assertTrue(self.eligible(self.page('2016-04-03'),archive=True))
  self.assertFalse(self.eligible(self.page('2016-04-03')))
  self.assertFalse(self.eligible(self.page('',upload='2016-04-03'),archive=True))
  self.assertFalse(self.eligible(self.page('1595'),archive=True))
  self.assertFalse(self.eligible(self.page('2017-04-03',title='File:Historic engraving.jpg'),archive=True))
 def test_archive_requires_sole_structured_subject(self):
  pages=[{'pageid':1,'title':'File:A.jpg'},{'pageid':2,'title':'File:B.jpg'}]
  def api(*a,**k):
   return {'entities':{'M1':{'claims':{'P180':[claim('Q123')]}},'M2':{'claims':{'P180':[claim('Q123'),claim('Q124')]}}}}
  env=dict(person_qids={'p001':'Q123'},stop=lambda:False,getpages=lambda **k:pages,metadata=lambda p,**k:dict(source=p['title'],kind='formal',date='2016-04-03'),eligible_caption=lambda p,archive=False:archive,attempted=set(),api=api,exact_depiction=exact_depiction,depicts_ids=depicts_ids)
  rows=isolated_function('structured_candidates',env)({'id':'p001','name':'Example'},12)
  self.assertEqual(len(rows),1)
  self.assertTrue(rows[0]['archivalSource'])
  self.assertEqual(rows[0]['archiveCaptureDate'],'2016-04-03')


class ExactNamedDiscoveryTest(unittest.TestCase):
 def test_requires_independent_caption_and_deduplicates(self):
  queries=[]
  def getpages(**kw):
   queries.append(kw)
   return [{'id':'confirmed','proof':('source-title-and-description','Example Name')},{'id':'confirmed','proof':('source-title-and-description','Example Name')},{'id':'title-only','proof':('source-title','Example Name')},{'id':'old','proof':('source-title-and-description','Example Name')},{'id':'known','proof':('source-title-and-description','Example Name')}]
  env=dict(stop=lambda:False,normalized_name=lambda n:n.casefold(),getpages=getpages,eligible_caption=lambda p:p['id']!='old',evidence_for=lambda p,n:p['proof'],metadata=lambda p:dict(source=p['id'],kind='formal'),attempted={('p001','known')},person_qids={'p001':'Q123'})
  discover=isolated_function('named_filename_candidates',env)
  for phase in range(16,20):
   rows,complete=discover({'id':'p001'},['Example Name','Alternate Name'],phase)
   self.assertEqual([x['source'] for x in rows],['confirmed'])
   self.assertEqual(rows[0]['sourceQid'],'Q123')
   self.assertEqual(queries[-1]['gsroffset'],40*((phase-16)%2))
   self.assertIn('Alternate Name' if phase>=18 else 'Example Name',queries[-1]['gsrsearch'])
   self.assertTrue(complete)


class StructuredObjectsTest(unittest.TestCase):
 def test_metadata_allows_only_explicit_nonhuman_objects(self):
  from structured_objects import approved_object,single_named_subject
  def entity(label,types=()):
   return {'labels':{'en':{'value':label}},'claims':{'P31':[claim(q) for q in types]}}
  table=entity('table');flag=entity('national flag')
  entities={'Q10':table,'Q11':flag}
  self.assertTrue(approved_object(entity('microphone'),entities))
  self.assertTrue(approved_object(entity('Flag of Example',('Q11',)),entities))
  self.assertFalse(approved_object(entity('microphone',('Q5',)),entities))
  self.assertFalse(approved_object(entity('group of people'),entities))
  self.assertFalse(approved_object(entity('unknown item',('Q999',)),entities))
  self.assertFalse(approved_object({'missing':''},entities))
  self.assertTrue(single_named_subject({'Q1','Q10'},'Q1',{'Q10'}))
  self.assertFalse(single_named_subject({'Q1','Q10','Q2'},'Q1',{'Q10'}))
  self.assertFalse(single_named_subject({'Q10'},'Q1',{'Q10'}))
 def test_new_phase_checks_actual_structured_objects(self):
  from structured_objects import single_named_subject
  queries=[]
  pages=[{'pageid':1,'title':'File:A.jpg'},{'pageid':2,'title':'File:B.jpg'},{'pageid':3,'title':'File:C.jpg'}]
  def getpages(**kw):
   queries.append(kw);return pages
  def api(*a,**kw):
   return {'entities':{'M1':{'claims':{'P180':[claim('Q1'),claim('Q10')]}},'M2':{'claims':{'P180':[claim('Q1'),claim('Q2')]}},'M3':{'claims':{'P180':[claim('Q10')]}}}}
  env=dict(person_qids={'p001':'Q1'},stop=lambda:False,getpages=getpages,metadata=lambda p,**kw:dict(source=p['title'],kind='formal'),eligible_caption=lambda p:True,attempted=set(),api=api,depicts_ids=depicts_ids,resolve_objects=lambda ids,*a:{'Q10'}&ids,object_cache={},single_named_subject=single_named_subject)
  discover=isolated_function('object_aware_candidates',env)
  for phase in range(20,24):
   rows,complete=discover({'id':'p001','name':'Example'},phase)
   self.assertEqual([x['source'] for x in rows],['File:A.jpg'])
   self.assertEqual(rows[0]['sourceDepictedObjects'],['Q10'])
   self.assertEqual(queries[-1]['gsroffset'],40*(phase-20))
   self.assertTrue(complete)

if __name__=='__main__':unittest.main()

