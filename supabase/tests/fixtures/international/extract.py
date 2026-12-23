"""Recreate with python3 extract.py PROGRAMME.pdf NOTICE.html, using Poppler pdftotext.
The JSON contains public excerpts only. Page numbers are physical PDF pages.
"""
from pathlib import Path
import html, json, re, subprocess, sys
programme, notice = sys.argv[1:]
pages = subprocess.check_output(['pdftotext', '-layout', programme, '-']).decode().split('\f')
topics = pages[0].split('\nProgramme\n')[1].split('\n\n')[0].splitlines()
excerpts = {'1': pages[0].split('©')[0].strip()}
for number, page in enumerate(pages[1:], 2):
    headings = [line.strip() for line in page.splitlines() if line.strip() in topics]
    if headings:
        excerpts[str(number)] = '\n'.join(headings)
body = Path(notice).read_text().split('field--name-body')[-1].split('</div>')[0]
body = body[body.index('I. Épreuve écrite'):]
text = html.unescape(re.sub('<[^>]*>', '', re.sub('</(?:p|li|h2|h3)>', '\n', body))).replace('\xa0',' ')
data = dict(programmeUrl='https://eduscol.education.fr/document/24568/download',
    noticeUrl='https://www.education.gouv.fr/bo/2026/Hebdo4/MENE2622642N',
    topics=topics, programme=excerpts, notice=text.strip())
Path(__file__).with_name('written-maths.json').write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n')
