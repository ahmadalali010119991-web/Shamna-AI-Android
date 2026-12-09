"""Find lead images through Wikipedia articles linked to validated human QIDs.

Only shared Commons files with an independent caption/title match can enter
the normal candidate screen. Article images alone never establish identity.
"""
import re


BASE_EDITIONS = ('ar', 'en', 'fr', 'de', 'tr', 'es')
COUNTRY_EDITIONS = {
    'إيران': ('fa',), 'إسرائيل': ('he',), 'إيطاليا': ('it',),
    'هولندا': ('nl',), 'بلجيكا': ('nl',), 'سويسرا': ('it',),
    'السويد': ('sv',), 'النرويج': ('no', 'nn'), 'الدنمارك': ('da',),
    'فنلندا': ('fi', 'sv'), 'بولندا': ('pl',), 'اليونان': ('el',),
    'أوكرانيا': ('uk',), 'روسيا': ('ru',), 'الصين': ('zh',),
    'الهند': ('hi', 'bn', 'ta'), 'باكستان': ('ur',), 'إندونيسيا': ('id',),
    'ماليزيا': ('ms',), 'اليابان': ('ja',), 'كوريا الجنوبية': ('ko',),
    'كوريا الشمالية': ('ko',), 'البرازيل': ('pt',),
    'جنوب إفريقيا': ('af', 'zu'), 'إثيوبيا': ('am',),
    'كينيا': ('sw',), 'نيجيريا': ('ha', 'yo', 'ig'),
    'الصومال': ('so',), 'جيبوتي': ('so',), 'الاتحاد الأوروبي': ('it', 'nl', 'pl'),
}


def preferred_editions(person):
    # Regional-language sources are leads only, not attribution evidence.
    return tuple(dict.fromkeys(BASE_EDITIONS + COUNTRY_EDITIONS.get(person.get('country'), ())))


def collect(people, qids, labels, api, getpages, metadata, evidence_for,
            eligible_caption, attempted, add, stop, completed):
    for offset in range(0, len(people), 20):
        if stop():
            return
        batch = people[offset:offset + 20]
        editions = tuple(dict.fromkeys(lang for person in batch for lang in preferred_editions(person)))
        pending = {qids[e['id']]: e for e in batch if e['id'] in qids
                   and any((qids[e['id']], lang) not in completed for lang in preferred_editions(e))}
        if not pending:
            continue
        try:
            entities = api('www.wikidata.org', action='wbgetentities',
                           ids='|'.join(pending), props='sitelinks',
                           sitefilter='|'.join(lang+'wiki' for lang in editions))['entities']
        except (KeyError, OSError, ValueError) as err:
            print('Language sitelinks:', str(err)[:160], flush=True)
            continue
        for lang in editions:
            if stop():
                return
            titles = {}
            for qid, person in pending.items():
                if lang not in preferred_editions(person) or (qid, lang) in completed or qid not in entities:
                    continue
                title = entities[qid].get('sitelinks', {}).get(lang+'wiki', {}).get('title')
                if title and '|' not in title:
                    titles[title] = (qid, person)
                elif 'sitelinks' in entities[qid]:
                    completed.add((qid, lang))
            if not titles:
                continue
            try:
                host = lang + '.wikipedia.org'
                pages = api(host, action='query', titles='|'.join(titles),
                            prop='pageprops|pageimages', ppprop='wikibase_item',
                            piprop='name', pilimit=len(titles))['query']['pages']
                files = {}
                for page in pages.values():
                    pair = titles.get(page.get('title'))
                    if not pair or pair[0] != page.get('pageprops', {}).get('wikibase_item'):
                        continue
                    filename = page.get('pageimage', '')
                    if not re.fullmatch(r'[^|/\\\r\n]+\.(?:png|jpe?g|webp)', filename, re.I):
                        completed.add((pair[0], lang))
                        continue
                    files.setdefault('File:'+filename.replace('_', ' '), []).append(pair)
                if not files:
                    continue
                local = api(host, action='query', titles='|'.join(files),
                            prop='imageinfo', iiprop='url')['query']['pages'].values()
                shared = {p['title'] for p in local if p.get('imagerepository') == 'shared'}
                for title in files.keys() - shared:
                    for qid, _ in files[title]:
                        completed.add((qid, lang))
                if not shared:
                    continue
                for page in getpages(titles='|'.join(sorted(shared))):
                    title = page.get('title')
                    if title not in shared:
                        continue
                    for qid, person in files[title]:
                        if stop():
                            return
                        gid = person['id']
                        names = [person['title'].split(' (')[0], person['name'], *labels.get(gid, [])]
                        proof = evidence_for(page, names) if eligible_caption(page) else None
                        entry = metadata(page, allow_source_crop=True) if proof else None
                        if entry and (gid, entry['source']) not in attempted:
                            entry.update(sourceEvidence=proof[0], sourceName=proof[1],
                                         sourceQid=qid, discoveryWiki=lang, reviewRequired=True)
                            add(person, entry)
                            # Transient image retrieval failures are retryable. The
                            # normal rejection ledger handles durable decisions.
                            continue
                        completed.add((qid, lang))
            except (KeyError, OSError, ValueError) as err:
                print('Language portrait lookup:', lang, str(err)[:160], flush=True)
