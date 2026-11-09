"""V1: 두 Codex 창 녹화를 질문 도착 시점에 맞춰 병렬 편집하고 표 26으로 끝낸다."""
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

LECTURE = Path(__file__).resolve().parents[2]
RAW = LECTURE.parent / '시연용/V1/표26_데스크톱'
SLIDES = LECTURE / '슬라이드'
FONT = '/System/Library/Fonts/AppleSDGothicNeo.ttc'
INK = '#14251c'
SIZE = (1920, 1080)
PANEL_WIDTH = 928
# 2940×1732 원본에서 좌측 다른 채팅 목록과 우측 이전 실습 파일을 제외한다.
CHAT_X, CHAT_Y, CHAT_W, CHAT_H = 885, 766, 1256, 950
FPS, CHAT_SECONDS = 25, 16
# 시연 창에 이번 검증 질문이 처음 표시되는 프레임.
START = {'A': 16.78, 'B': 17.34}


def label(canvas, x, y, text, size, *, bold=False, color=INK):
    font = ImageFont.truetype(FONT, size, index=6 if bold else 4)
    ImageDraw.Draw(canvas).text((x, y), text, font=font, fill=color, anchor='lt')


def ffmpeg(args):
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-filter_complex_threads', '3', *map(str, args)], check=True)


def chat_frame():
    image = Image.new('RGB', SIZE, '#f8f9f6')
    label(image, 40, 38, '딜리 예비조사  ·  표 26', 34)
    label(image, 40, 97, '“철분강장제 처방 산모는 총 6,174명이다.”', 61, bold=True)
    draw = ImageDraw.Draw(image)
    for x, title in [(24, '일반 텍스트 추출'), (968, 'kordoc으로 표 구조 보존')]:
        draw.rectangle((x, 219, x+PANEL_WIDTH-1, 1032), fill='white', outline='#d5ddd4', width=2)
        draw.rectangle((x, 219, x+PANEL_WIDTH-1, 302), fill=INK)
        label(image, x+25, 244, title, 39, bold=True, color='white')
    return image


def parsing_frames(tmp):
    evidence = LECTURE / '실험기록/2026-11-09_V1_표26'
    flat = (evidence / '입력_일반텍스트.txt').read_text().splitlines()
    html = (evidence / '입력_kordoc.txt').read_text().split('[표26]', 1)[1]
    rows = re.findall(r'<tr>(.*?)</tr>', html)
    header_tags = re.findall(r'<th colspan="2">.*?</th>', rows[0])[-2:]
    subcells = re.findall(r'<td>(.*?)</td>', rows[1])[-4:]
    totals = re.findall(r'<td>(.*?)</td>', rows[-1])[-4:]
    head_start = flat.index('철분강장제', next(i for i,s in enumerate(flat) if s.startswith('[표26]')))
    last_value = flat.index('5,139', flat.index('총합', head_start))
    assert [v for v in flat[last_value:last_value+7] if v] == totals
    assert len(header_tags) == 2 and subcells == ['No.', '%'] * 2
    for step, (title, summary) in enumerate([
        ('두 대화가 받은 표 26의 머리글', '일반 텍스트에는 철분 처방이 먼저 나옵니다. kordoc 표에서는 PNC2가 먼저입니다.'),
        ('총합 행 끝의 숫자는 같은 순서입니다', 'kordoc에서는 5,139명이 PNC2의 No. 칸에, 6,174명이 철분 처방의 No. 칸에 들어갑니다.'),
    ]):
        img = Image.new('RGB', SIZE, '#f8f9f6')
        draw = ImageDraw.Draw(img)
        label(img, 48, 46, '딜리 예비조사  ·  PDF 49쪽  ·  실제 입력 파일 발췌', 34)
        label(img, 44, 112, title, 62, bold=True)
        for x, condition, filename in [(32, '일반 텍스트 추출', '입력_일반텍스트.txt'),
                                       (968, 'kordoc으로 표 구조 보존', '입력_kordoc.txt')]:
            draw.rectangle((x, 236, x+918, 856), fill='white', outline='#c7d2c9', width=2)
            draw.rectangle((x, 236, x+918, 318), fill=INK)
            label(img, x+28, 261, condition, 40, bold=True, color='white')
            label(img, x+28, 355, filename, 32, color='#516253')
        if step == 0:
            start, end = head_start - 2, head_start + 4
        else:
            start, end = last_value, last_value + 7
        for offset, index in enumerate(range(start, end)):
            y = 447 + offset * 48
            if flat[index] in ('철분강장제','처방산모수','5,139','6,174','PNC2'):
                draw.rectangle((150, y-7, 610, y+37), fill='#e7efdc')
            label(img, 64, y+3, str(index+1), 26, color='#748077')
            if flat[index]:
                label(img, 176, y, flat[index], 38, bold=True)
        if step == 0:
            label(img, 999, 423, 'HTML 머리글의 마지막 두 셀', 34, color='#516253')
            for i, tag in enumerate(header_tags):
                y=503+i*108
                draw.rectangle((992,y-16,1856,y+55), fill='#e7efdc')
                label(img, 1011, y, tag, 33, bold=True)
            label(img, 998, 751, 'colspan="2"  ·  각 지표에 인원과 비율 두 칸', 33)
        else:
            label(img, 998, 423, 'HTML 셀을 표로 표시  ·  총합 행 발췌', 34, color='#516253')
            for i, tag in enumerate(header_tags):
                x=994+i*444
                name=re.sub(r'<[^>]+>', ' ', tag).strip()
                draw.rectangle((x,505,x+439,593), fill='#e7efdc',outline='#9fad9e',width=2)
                label(img,x+17,531,name,37,bold=True)
                for j in range(2):
                    cellx = x+220*j
                    draw.rectangle((cellx,593,cellx+220,767), outline='#a5b0a6',width=2)
                    label(img,cellx+20,620,subcells[i*2+j],32,color='#516253')
                    label(img,cellx+20,691,totals[i*2+j],48,bold=j==0)
        draw.rectangle((0,914,1920,1080), fill=INK)
        label(img,48,971,summary,39,bold=True,color='white')
        img.save(tmp / f'parse{step}.png')


def conclusion(tmp):
    table = Image.open(SLIDES / 'assets/dili-table26.png').convert('RGBA')
    for index in range(2):
        canvas = Image.new('RGB', SIZE, 'white')
        label(canvas, 60, 43, 'KOICA 딜리 예비조사 결과보고서  ·  PDF 49쪽', 36)
        label(canvas, 60, 112, '원문 표 26에서 두 열의 총합을 확인합니다', 60, bold=True)
        overlay = Image.new('RGBA', table.size)
        if index:
            draw = ImageDraw.Draw(overlay)
            for x1, x2, color in [(1219, 1504, '#516253'), (1505, 1788, '#59761c')]:
                mid = (x1+x2)//2
                draw.rectangle((x1, 97, x2-1, 184), outline=color, width=5)
                draw.rectangle((x1, 185, mid-1, 739), outline=color, width=5)
                draw.rectangle((x1, 665, mid-1, 739), fill=(185, 220, 80, 78), outline=color, width=6)
        canvas.paste(Image.alpha_composite(table, overlay).convert('RGB'), (56, 213))
        label(canvas, 62, 999, '딜리 보건국 제공, 2022 기준', 33)
        canvas.save(tmp / f'check{index}.png')


def render(target):
    clips = [next((RAW / side / 'raw').glob('*.skbundle/media/raw/screen_display_0.mp4')) for side in START]
    with tempfile.TemporaryDirectory() as folder:
        tmp = Path(folder)
        chat_frame().save(tmp / 'canvas.png')
        parsing_frames(tmp)
        conclusion(tmp)
        inputs = ['-loop', '1', '-framerate', FPS, '-t', CHAT_SECONDS, '-i', tmp / 'canvas.png']
        filters = []
        for i, (side, clip) in enumerate(zip(START, clips), 1):
            inputs.extend(['-ss', START[side], '-t', CHAT_SECONDS, '-i', clip])
            filters.append(f'[{i}:v]fps={FPS},crop={CHAT_W}:{CHAT_H}:{CHAT_X}:{CHAT_Y},scale={PANEL_WIDTH}:-2,setsar=1[p{i}]')
        # 상단에 남은 이전 턴 일부를 가린다. 새 질문 위의 발신 표시부터 실제 대화 픽셀은 그대로 사용한다.
        # 스크롤이 끝난 뒤에는 질문 머리글이 각각 y=약 10, y=약 94에 위치한다.
        filters.extend([
            "[p1]drawbox=x=0:y=0:w=iw:h=155:c=white:t=fill:enable='lt(t,3.1)',drawbox=x=0:y=0:w=iw:h=7:c=white:t=fill[left]",
            "[p2]drawbox=x=0:y=0:w=iw:h=155:c=white:t=fill:enable='lt(t,6.0)',drawbox=x=0:y=0:w=iw:h=94:c=white:t=fill[right]",
            '[0:v][left]overlay=24:310[c]', '[c][right]overlay=968:310,format=yuv420p[chat]',
        ])
        for still, seconds in [('parse0', 8), ('parse1', 8), ('check0', 2), ('check1', 6)]:
            inputs.extend(['-loop', '1', '-framerate', FPS, '-t', seconds, '-i', tmp / f'{still}.png'])
        filters.append('[chat][3:v][4:v][5:v][6:v]concat=n=5:v=1:a=0,fps=25[out]')
        ffmpeg([*inputs, '-filter_complex', ';'.join(filters), '-map', '[out]', '-an', '-c:v', 'libx264',
                '-t', str(CHAT_SECONDS + 24), '-r', str(FPS), '-threads', '4', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', tmp / 'V1.mp4'])
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(tmp / 'V1.mp4', target)


if __name__ == '__main__':
    render(Path(sys.argv[1]) if len(sys.argv) > 1 else SLIDES / 'media/V1.mp4')
