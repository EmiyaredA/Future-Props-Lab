#!/usr/bin/env python3
"""Extract three manually verified body rectangles without upscaling or redrawing."""
import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


def extract(source, boxes, output, min_height=0):
    with Image.open(source) as original:
        image = original.convert('RGB')
    views = []
    for box in boxes:
        x0, y0, x1, y1 = box
        if not (0 <= x0 < x1 <= image.width and 0 <= y0 < y1 <= image.height):
            raise ValueError('rectangle is outside the original image')
        views.append(image.crop(box))
    # No resampling: a common crop baseline preserves source drawing and proportions.
    body_height = max(view.height for view in views)
    if body_height < min_height:
        raise ValueError(f'view height {body_height} is below {min_height}; use a clearer source or regenerate')
    margin = max(16, body_height // 40)
    label_height = max(40, body_height // 22)
    height = body_height + label_height + 2 * margin
    width = max(round(height * 8 / 7), sum(v.width for v in views) + 4 * margin)
    canvas = Image.new('RGB', (width, height), image.getpixel((0, 0)))
    draw = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype('DejaVuSans.ttf', max(18, label_height // 2))
    except OSError:
        font = ImageFont.load_default(size=max(18, label_height // 2))
    gap = (width - sum(v.width for v in views)) // 4
    x = gap
    for view, label in zip(views, ('FRONT', 'STRICT SIDE', 'BACK')):
        canvas.paste(view, (x, height - margin - view.height))
        draw.text((x + view.width / 2, margin), label, font=font, fill='#444444', anchor='mt')
        x += view.width + gap
    Path(output).parent.mkdir(parents=True, exist_ok=True)
    canvas.save(output)
    return canvas.size


def rectangle(value):
    parts = tuple(int(p) for p in value.split(','))
    if len(parts) != 4:
        raise argparse.ArgumentTypeError('use x0,y0,x1,y1 in original pixels')
    return parts


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source')
    parser.add_argument('output')
    parser.add_argument('--region', type=rectangle, help='verified complete three-view panel including labels; preserve every source pixel')
    parser.add_argument('--front', type=rectangle)
    parser.add_argument('--side', type=rectangle)
    parser.add_argument('--back', type=rectangle)
    parser.add_argument('--min-height', type=int, default=0)
    args = parser.parse_args()
    if args.region:
        if any([args.front, args.side, args.back]): parser.error('use either --region or three view rectangles')
        with Image.open(args.source) as image:
            x0,y0,x1,y1=args.region
            if not (0 <= x0 < x1 <= image.width and 0 <= y0 < y1 <= image.height): parser.error('rectangle is outside the original image')
            if y1-y0 < args.min_height: parser.error('region is below requested minimum height')
            result=image.crop(args.region)
            Path(args.output).parent.mkdir(parents=True, exist_ok=True)
            result.save(args.output)
            print(result.size)
    else:
        if not all([args.front, args.side, args.back]): parser.error('provide --region or all of --front --side --back')
        print(extract(args.source, [args.front, args.side, args.back], args.output, args.min_height))
