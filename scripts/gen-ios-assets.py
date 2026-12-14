#!/usr/bin/env python3
"""One Ledger —— 一次性生成 iOS 图标、启动图与 PWA 图标。

依赖：Python 3 + Pillow（pip install pillow）
用法：python scripts/gen-ios-assets.py
素材：assets/icon.png（1024 方形、无 alpha）、assets/icon-rounded.png（512 圆角、带 alpha）
产物：
  ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png
  ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732{,-1,-2}.png
  public/icon-192.png、icon-512.png、icon-512-maskable.png、apple-touch-icon.png
说明：`npx cap sync ios` 不会覆盖 Assets.xcassets，但为了可重现，改完图标请重跑本脚本。
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
BG = (0xF4, 0xF2, 0xED)


def on_bg(mark: Image.Image, size: int, pad_ratio: float) -> Image.Image:
    canvas = Image.new('RGB', (size, size), BG)
    inner = int(size * (1 - 2 * pad_ratio))
    scaled = mark.resize((inner, inner), Image.LANCZOS)
    off = (size - inner) // 2
    canvas.paste(scaled, (off, off), scaled)
    return canvas


def main() -> None:
    icon = Image.open(ROOT / 'assets/icon.png').convert('RGB')
    rounded = Image.open(ROOT / 'assets/icon-rounded.png').convert('RGBA')

    app_icon = ROOT / 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'
    icon.resize((1024, 1024), Image.LANCZOS).save(app_icon, 'PNG')
    print('[ok]', app_icon.relative_to(ROOT))

    splash_dir = ROOT / 'ios/App/App/Assets.xcassets/Splash.imageset'
    splash = Image.new('RGB', (2732, 2732), BG)
    mark = rounded.resize((760, 760), Image.LANCZOS)
    splash.paste(mark, ((2732 - 760) // 2, (2732 - 760) // 2 - 80), mark)
    for name in ('splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png'):
        splash.save(splash_dir / name, 'PNG')
        print('[ok]', (splash_dir / name).relative_to(ROOT))

    public = ROOT / 'public'
    on_bg(rounded, 192, 0.02).save(public / 'icon-192.png', 'PNG')
    on_bg(rounded, 512, 0.02).save(public / 'icon-512.png', 'PNG')
    on_bg(rounded, 180, 0.02).save(public / 'apple-touch-icon.png', 'PNG')
    on_bg(rounded, 512, 0.18).save(public / 'icon-512-maskable.png', 'PNG')
    print('[ok] public/icon-192.png, icon-512.png, icon-512-maskable.png, apple-touch-icon.png')


if __name__ == '__main__':
    main()