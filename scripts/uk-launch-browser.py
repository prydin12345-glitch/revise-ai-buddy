"""Offline build only. See docs/independent-launch.md. No provider traffic."""
from playwright.sync_api import sync_playwright, expect
import json, base64, time, re, os
expect.set_options(timeout=15000)
from urllib.parse import urlparse
paper=json.load(open(os.environ['EXAMLY_FIXTURE_OUT']))
origin='http://127.0.0.1:4173'
user=dict(id='78bc6204-5d45-4100-b091-181749a13d28',email='fixture@example.invalid',aud='authenticated',
          app_metadata={'provider':'email'},user_metadata={'first_name':'Sam','signup_role':'teacher','examly_qa':['classes']})
def enc(v):return base64.urlsafe_b64encode(json.dumps(v).encode()).decode().strip('=')
exp=int(time.time())+3600
session=dict(user=user,access_token=enc({'alg':'HS256'})+'.'+enc({'sub':user['id'],'exp':exp})+'.bW9jaw',refresh_token='offline',expires_at=exp,expires_in=3600,token_type='bearer')
subject=dict(id='22423c95-44d9-495a-ab11-b65ba0634cda',name='Biology',category='science')
def walk(browser,width):
    ctx=browser.new_context(viewport=dict(width=width,height=850),service_workers='block')
    ctx.route_web_socket('**/*',lambda ws:ws.close())
    page=ctx.new_page()
    page.set_default_timeout(16000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    ready=False
    auth=False
    profiles=[]
    def intercept(route):
        nonlocal ready,auth
        request=route.request
        if request.url.startswith(origin+'/'):return route.continue_()
        if not request.url.startswith('https://offline.invalid/'):return route.abort()
        path=urlparse(request.url).path
        table=path.split('/')[-1]
        data=[]
        if path.startswith('/functions/'):
            if table=='profile-builder':
                body=request.post_data_json
                if body['action']=='propose':
                    assert body['presetId']==paper['profile_template']['presetId']
                    data={'proposal':paper['profile_template']}
                else:
                    assert body['action']=='save'
                    profiles.append(paper)
                    data={'profile':paper}
            elif table=='notifications-api': data={'notifications':[]}
            else: errors.append('Unexpected function '+path)
        elif path.startswith('/auth/'):
            if table=='signup':
                assert request.post_data_json['data']['signup_role']=='student'
                auth=True
                data=session
            else:data=user
        elif table=='save_setup_subjects':
            body=request.post_data_json
            if body['p_finish']:
                assert body['p_subjects'][0]['exam_board']=='aqa'
                ready=True
            data=None
        elif table=='examly_credit_summary':
            data=dict(balance=250,allowance=250,history=[],prices=dict(exam_generation=10,exam_marking=5,practice_generation=3,practice_marking=1,profile_creation=5,tutoring=1))
        elif table=='subjects':data=[subject,dict(subject,name='Plumbing',id='extra')]
        elif table=='user_roles':data=[dict(role='student',metadata=dict(is_primary=True))]
        elif table=='user_profiles':data=[dict(id=user['id'],first_name='Sam',last_name='Study',country='FR')]
        elif table=='user_preferences':data=[dict(user_id=user['id'],curriculum_region='GB',language='en')]
        elif table=='user_onboarding_status':data=[dict(subjects_completed=True,goals_completed=True)] if ready else []
        elif table=='user_subjects' and ready:data=[dict(id='sub',subject_name='Biology',subject_color='#2563eb',subject_id=subject['id'],exam_board='aqa',educational_tier='level2_gcse')]
        elif table=='subject_exam_profiles':data=profiles
        if isinstance(data,list) and 'object+json' in request.headers.get('accept',''): data=data[0] if data else None
        route.fulfill(json=data if data is not None else {},headers={'access-control-allow-origin':'*','content-range':'0-0/1'})
    ctx.route('**/*',intercept)
    def go(url):
        page.goto(origin+url)
        page.wait_for_timeout(950)
    def button(label):
        page.get_by_role('button',name=label,exact=True).first.click()
    def check():
        page.wait_for_function('document.body.innerText.length>50 && !document.body.innerText.includes("Checking account")')
        text=page.locator('body').inner_text()
        assert len(text)>12 and not re.search('Join class|Join a class|My Classes|Ask AI|Upgrade|Example Questions|Import Reference|Upload Insert|AI.Generated Resources|Use Original Structure|Create a class|Choose Pro',text,re.I),text
        assert page.locator('input[type=file]').count()==0
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    try:
        go('/')
        check()
        button('Necessary only')
        go('/auth?mode=signup')
        expect(page.get_by_role('radio')).to_have_count(0)
        page.locator('#firstName').fill('Sam')
        page.locator('#lastName').fill('Study')
        page.locator('input[type=email]').fill(user['email'])
        page.locator('input[type=password]').first.fill('Strongfixture1!')
        button('Create account')
        page.wait_for_timeout(950)
        assert auth
        go('/onboarding')
        page.get_by_text("Biology",exact=True).first.click()
        expect(page.get_by_text('Plumbing')).to_have_count(0)
        if page.get_by_text('Necessary only').count():button('Necessary only')
        button('Continue')
        page.locator('select').first.select_option('level2_gcse')
        page.get_by_label('Exam board').select_option('aqa')
        if page.get_by_text('Necessary only').count():button('Necessary only')
        button('Continue')
        button('Go to Examly')
        page.wait_for_url('**/dashboard')
        page.wait_for_timeout(600)
        check()
        for url in ['/my-classes','/tutor/exams','/join/DEMO','/upload/old/format']:
            go(url)
            page.wait_for_url('**/dashboard')
            check()
        go('/settings?tab=personalization')
        page.get_by_text('Study preferences',exact=True).first.wait_for()
        check()
        assert page.get_by_label("Country of residence").input_value()=="FR"
        assert page.get_by_label("Curriculum country or system").locator('option[value=FR]').count()==0
        go('/my-subjects/Biology')
        button('Build profile for me')
        page.get_by_label('Assessment').select_option(value=paper['profile_template']['presetId'])
        button('Review profile')
        button('Save profile')
        page.wait_for_timeout(500)
        assert profiles
        for url in ['/upload','/create-practice-questions']:
            go(url+'?subject=Biology&profileId='+paper['id'])
            check()
            if url=='/upload':
                expect(page.get_by_text("Independent practice · Revision")).to_be_visible()
                page.locator('#exam-name').fill('Offline mock')
                for step in ['Structure','Settings','Review']:
                    button('Next')
                    expect(page.get_by_role("heading",name=step,exact=True)).to_be_visible()
                    check()
                expect(page.get_by_text("Check the front cover, then generate.")).to_be_visible()
            else:
                page.locator('#set-name').fill('Offline quiz')
                expect(page.get_by_text('Revision' ,exact=True).first).to_be_visible()
        assert not errors, errors
        print('PASS',width,flush=True)
    except Exception:
        print(width,page.url,page.locator('body').inner_text()[:850],errors[:3])
        raise
    finally:ctx.close()
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    for width in (1200,393):walk(b,width)
    b.close()
