#!/usr/bin/env python3
"""Convert eBible's licensed USFX verse text (not footnotes or Strong's tags).

Run with three pinned downloaded archives named bsb.zip, lsv.zip, fbv.zip.
No API access, publisher key, or protected edition is used. Never generate
or substitute missing passages. Flatten only the presentation markup and
normalize formatting whitespace, retaining source verse IDs and wording.
"""
import hashlib, json, pathlib, re, sys, xml.etree.ElementTree as ET, zipfile

CODES='GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'.split()
SOURCE={
 'bsb':{'name':'Berean Standard Bible','copyright':'Public domain; BSB Publishing, LLC','license':'Public Domain','rights':'https://berean.bible/terms.htm','publisher':'https://berean.bible/','expected':31086},
 'lsv':{'name':'Literal Standard Version','copyright':'© 2020 Covenant Press','license':'CC BY-SA 4.0','rights':'https://ebible.org/englsv/copyright.htm','publisher':'https://www.lsvbible.com/','expected':31104},
 'fbv':{'name':'Free Bible Version','copyright':'© 2018 Dr. Jonathan Gallagher','license':'CC BY-SA 4.0','rights':'https://ebible.org/engfbv/copyright.htm','publisher':'https://www.freebibleversion.org/','expected':31104}
}

def book_verses(book):
    chapters=[]; verse=None; chunks=[]
    def add(s):
        if verse is not None and s: chunks.append(s)
    def visit(el):
        nonlocal verse,chunks
        if el.tag=='c':
            assert verse is None and int(el.get('id'))==len(chapters)+1
            chapters.append([])
        elif el.tag=='v':
            assert chapters and verse is None
            verse=int(el.get('id')); chunks=[]
        elif el.tag=='ve':
            assert verse is not None, (book.get('id'),len(chapters))
            text=re.sub(r'\s+', ' ', ''.join(chunks)).strip()
            # The publisher marks some verses with footnotes only (e.g. Matthew 17:21).
            # Retain that source verse number as an empty row, never fabricate text.
            assert not chapters[-1] or verse>chapters[-1][-1][0],(book.get('id'),len(chapters),verse)
            chapters[-1].append([verse,text]); verse=None; chunks=[]
        elif el.tag in {'f','x','id','h','toc','s'}:
            return
        else:
            add(el.text)
            for child in el:
                visit(child);add(child.tail)
    visit(book)
    assert verse is None and all(chapters)
    return chapters

root=pathlib.Path(__file__).resolve().parents[1]/'modules/scripture/packs'
source_dir=pathlib.Path(sys.argv[1]); root.mkdir(parents=True,exist_ok=True)
manifest={}
for edition, metadata in SOURCE.items():
    source=source_dir/(edition+'.zip')
    with zipfile.ZipFile(source) as z:
        blob=z.read('eng'+edition+'_usfx.xml')
        xml=ET.fromstring(blob)
        books=xml.findall('book')
        assert [book.get('id') for book in books]==CODES
        data={book.get('id'):book_verses(book) for book in books}
        chapters=sum(map(len,data.values()));verses=sum(len(v) for rows in data.values() for v in rows)
        assert chapters==1189 and verses==metadata['expected'], (edition,chapters,verses)
        # Separate small groups with explicit imports for Hermes/Metro.
        parts=[]; group={}; size=0
        for code,rows in data.items():
            encoded=json.dumps({code:rows},ensure_ascii=False,separators=(',',':')).encode()
            if group and size+len(encoded)>360000:
                parts.append(group);group={};size=0
            group[code]=rows;size+=len(encoded)
        if group: parts.append(group)
        out=root/edition;out.mkdir(exist_ok=True)
        for path in out.glob('part*.mjs'):path.unlink()
        hashes={}
        for i, part in enumerate(parts):
            filename=f'part{i:02}.mjs'
            js='// '+metadata['name']+' · '+metadata['copyright']+' · '+metadata['license']+' · Verse text only.\nexport default '+json.dumps(part,ensure_ascii=False,separators=(',',':'))+';\n'
            (out/filename).write_text(js,encoding='utf-8');hashes[filename]=hashlib.sha256(js.encode()).hexdigest()
        imports='\n'.join(f"import p{i} from './part{i:02}.mjs';" for i in range(len(parts)))
        (out/'index.mjs').write_text(imports+'\nexport default Object.assign({},'+','.join(f'p{i}' for i in range(len(parts)))+');\n',encoding='utf-8')
        (out/'source-notice.html').write_bytes(z.read('copr.htm'))
        manifest[edition.upper()]={**metadata,'source':'https://ebible.org/Scriptures/eng'+edition+'_usfx.zip','revision':'eBible source dated 2026-12-25','archiveSha256':hashlib.sha256(source.read_bytes()).hexdigest(),'sourceSha256':hashlib.sha256(blob).hexdigest(),'books':len(data),'chapters':chapters,'verses':verses,'omittedVerses':[[code,ci+1,v] for code,rows in data.items() for ci,chapter in enumerate(rows) for v,text in chapter if not text],'files':hashes,'noticeSha256':hashlib.sha256(z.read('copr.htm')).hexdigest()}
(root/'manifest.mjs').write_text('// Source artefacts and generated text-file SHA-256 values; no keys.\nexport default '+json.dumps(manifest,ensure_ascii=False,indent=2)+';\n',encoding='utf-8')
