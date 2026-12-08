"""Resolve specific source-audit gaps without facial identification.
Rules are restricted to exact reviewed files and specific source records.
"""
import hashlib,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parents[1]
RULES={
 'p001-linked-original-1':dict(personId='p001',sha256='4d1f907e9b1aa8d8cd08d391cf5cf165fb0c4bf536ffe569a27bf492a25662ee',source='https://commons.wikimedia.org/wiki/File:Ilham_Aliyev_met_with_Ahmed_al-Sharaa%2C_April_2025.jpg',author='President.az',description='Ilham Aliyev met with President of Syria, Ahmed al-Sharaa in Antalya.',referenceSource='https://commons.wikimedia.org/wiki/File:Ahmed_al-Sharaa_in_April_2025.jpg',problems=['structured-subject-conflict'],evidence='documented-source-crop-link'),
 'p073-native-hd':dict(personId='p073',sha256='3572350d2404e6af08d4a7b5f6a8d4364a47c16619a6a3cb478261805cb30e6b',source='https://commons.wikimedia.org/wiki/File:Official_Presidential_Portrait_of_President_Donald_J._Trump_(2025)_(3x4).jpg',author='Daniel Torok',description='Official Presidential Portrait of President Donald J. Trump in his second term',qid='Q22686',problems=[],evidence='official-source-exact-name-variant'),
 'p074-v8':dict(personId='p074',sha256='a8a708137e22dae34a29de0031018321c77f36b03766f55c8e2deeb486ce807b',source='https://commons.wikimedia.org/wiki/File:Senator_Vance_official_portrait._118th_Congress.jpg',author='118th United States Congress',description='Senator Vance official portrait. 118th Congress',qid='Q28935729',problems=[],evidence='official-source-title-and-structured-subject'),
 'p114-v1':dict(personId='p114',sha256='7d6c650de71e1da8042f99a8cca019af6ba4002fdf46edda8120c0758eda1867',source='https://commons.wikimedia.org/wiki/File:New_Year%27s_Eve_from_President_of_Ukraine_Volodymyr_Zelensky_(31-12-2025).jpg',author='President.gov.ua',description='Новогоднее обращение президента Украины Владимира Зеленского.',problems=[],evidence='official-source-exact-name-variant'),
}
def resolve(report,photos,directory=None):
    directory=directory or ROOT/'full-source-audit'
    index=directory/'source-review-index.json'
    audit=directory/'audit.json'
    if not index.is_file() or not audit.is_file():return 0
    checks={r['photoId']:r for r in json.loads(index.read_text())}
    details={r['photoId']:r for r in json.loads(audit.read_text())['records']}
    count=0
    for g in report['groups']:
        for v in g['variants']:
            d=RULES.get(v['id']);r=checks.get(v['id']);a=details.get(v['id'])
            if not d or not r or not a or g['id']!=d['personId']:continue
            if v.get('quarantined') or v.get('soloExcluded'):continue
            if any(x.get('source')!=d['source'] for x in (v,r,a)):continue
            if r.get('personId')!=g['id'] or a.get('personId')!=g['id']:continue
            if r.get('sha256')!=d['sha256'] or a.get('problems')!=d['problems'] or r.get('problems')!=d['problems']:continue
            if a.get('sourceAuthor')!=d['author'] or a.get('description')!=d['description'] or a.get('sourceLicense')!=v.get('license'):continue
            if d.get('qid') and d['qid'] not in a.get('structuredSubjectQids',[]):continue
            p=photos/(v['id']+'.jpg')
            if not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest()!=d['sha256']:continue
            if d.get('referenceSource'):
                if not (v.get('referenceSource')==d['referenceSource'] and v.get('sourceEvidence')==d['evidence'] and v.get('editorialCompositionVerified') is True and v.get('sha256')==d['sha256']):continue
            v.update(sourceMetadataPassed=True,sourceEvidence=d['evidence'],sourceReview='exact source-specific resolution of audit 48076091856; composition/identity review independent',editorialIdentityConfirmed=False,reviewRequired=True)
            count+=1
    return count
