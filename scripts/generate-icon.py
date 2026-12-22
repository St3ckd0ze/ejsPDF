#!/usr/bin/env python3
"""Generate a 1024x1024 rounded squircle app icon for macOS & Windows from src/assets/ejs-logo.png."""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter


def make_squircle_mask(size: int, box_margin: int, radius: int, scale: int = 4) -> Image.Image:
    big_size = size * scale
    mask = Image.new("L", (big_size, big_size), 0)
    draw = ImageDraw.Draw(mask)
    m = box_margin * scale
    r = radius * scale
    draw.rounded_rectangle(
        [m, m, big_size - m - 1, big_size - m - 1],
        radius=r,
        fill=255,
    )
    return mask.resize((size, size), Image.Resampling.LANCZOS)


def build_windows_tile(logo: Image.Image, size: int) -> Image.Image:
    """Render a crisp Windows icon tile with minimal outer margin and no blurry drop shadow."""
    supersample = 4
    big = size * supersample
    margin = round(size * 0.03) * supersample
    tile_w = big - 2 * margin
    radius = max(1, round(tile_w * 0.20))

    mask = Image.new("L", (big, big), 0)
    mask_draw = ImageDraw.Draw(mask)
    mask_draw.rounded_rectangle(
        [margin, margin, big - margin - 1, big - margin - 1],
        radius=radius,
        fill=255,
    )

    grad = Image.new("RGBA", (big, big), (255, 255, 255, 255))
    grad_draw = ImageDraw.Draw(grad)
    y0 = margin
    y1 = big - margin
    span = max(1, y1 - y0)
    for y in range(y0, y1 + 1):
        t = (y - y0) / span
        grad_draw.line(
            [(margin, y), (big - margin, y)],
            fill=(round(255 - 10 * t), round(255 - 7 * t), round(255 - 3 * t), 255),
        )

    tile = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    tile.paste(grad, (0, 0), mask)

    # Crisp subtle rim for light & dark taskbars/explorers
    if size >= 24:
        rim = Image.new("RGBA", (big, big), (0, 0, 0, 0))
        rim_draw = ImageDraw.Draw(rim)
        rim_draw.rounded_rectangle(
            [margin + 1, margin + 1, big - margin - 2, big - margin - 2],
            radius=radius,
            outline=(148, 163, 184, 110),
            width=max(2, round(supersample * 0.75)),
        )
        tile = Image.alpha_composite(tile, rim)

    # Fill tile generously (92% for tiny taskbar/caption icons, 88% for larger icons)
    fill_ratio = 0.92 if size <= 32 else 0.88
    target_max = tile_w * fill_ratio
    lw, lh = logo.size
    scale = min(target_max / lw, target_max / lh)
    nw = max(1, round(lw * scale))
    nh = max(1, round(lh * scale))
    logo_scaled = logo.resize((nw, nh), Image.Resampling.LANCZOS)
    px = (big - nw) // 2
    py = (big - nh) // 2
    tile.paste(logo_scaled, (px, py), logo_scaled)

    out = tile.resize((size, size), Image.Resampling.LANCZOS)
    if size <= 48:
        out = out.filter(ImageFilter.UnsharpMask(radius=0.6, percent=95, threshold=6))
    else:
        out = out.filter(ImageFilter.UnsharpMask(radius=1.0, percent=85, threshold=5))
    return out


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    logo_path = root / "src" / "assets" / "ejs-logo.png"
    out_path = root / "build" / "icon.png"
    tight_out_path = root / "build" / "logo-tight.png"
    ico_out_path = root / "build" / "icon.ico"

    canvas_size = 1024
    tile_margin = 84  # tight Apple squircle bounds (tile_size = 856px)
    tile_size = canvas_size - 2 * tile_margin  # 856px
    corner_radius = 192  # macOS squircle ratio (~22.4% of tile width)

    mask = make_squircle_mask(canvas_size, tile_margin, corner_radius)

    # Soft drop shadow under squircle tile
    shadow_alpha = mask.copy()
    shadow_layer = Image.new("RGBA", (canvas_size, canvas_size), (15, 23, 42, 0))
    shadow_fill = Image.new("RGBA", (canvas_size, canvas_size), (15, 23, 42, 68))
    shadow_layer.paste(shadow_fill, (0, 14), shadow_alpha)
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=18))

    # Crisp white-to-cool-slate vertical gradient tile
    tile = Image.new("RGBA", (canvas_size, canvas_size), (255, 255, 255, 0))
    grad = Image.new("RGBA", (canvas_size, canvas_size), (255, 255, 255, 255))
    grad_draw = ImageDraw.Draw(grad)
    y_start = tile_margin
    y_end = canvas_size - tile_margin
    span = max(1, y_end - y_start)
    for y in range(y_start, y_end + 1):
        t = (y - y_start) / span
        r = round(255 - 12 * t)
        g = round(255 - 9 * t)
        b = round(255 - 4 * t)
        grad_draw.line([(tile_margin, y), (canvas_size - tile_margin, y)], fill=(r, g, b, 255))

    tile.paste(grad, (0, 0), mask)

    # Subtle 2px inner rim border for definition on both light & dark docks
    border_big = Image.new("RGBA", (canvas_size * 4, canvas_size * 4), (0, 0, 0, 0))
    border_draw = ImageDraw.Draw(border_big)
    m4 = tile_margin * 4
    r4 = corner_radius * 4
    border_draw.rounded_rectangle(
        [m4 + 2, m4 + 2, canvas_size * 4 - m4 - 3, canvas_size * 4 - m4 - 3],
        radius=r4,
        outline=(148, 163, 184, 90),
        width=8,
    )
    border_layer = border_big.resize((canvas_size, canvas_size), Image.Resampling.LANCZOS)

    # Scale EJS logo large (~90% of tile width) with LANCZOS + subtle crispness pass
    logo = Image.open(logo_path).convert("RGBA")
    bbox = logo.getbbox()
    if bbox:
        logo = logo.crop(bbox)

    # Save tightly cropped transparent logo for Splash Screen (max edge 512px)
    lw, lh = logo.size
    tight_scale = 512 / max(lw, lh)
    tight_w = round(lw * tight_scale)
    tight_h = round(lh * tight_scale)
    logo_tight = logo.resize((tight_w, tight_h), Image.Resampling.LANCZOS)
    logo_tight = logo_tight.filter(ImageFilter.UnsharpMask(radius=1.2, percent=105, threshold=4))
    logo_tight.save(tight_out_path, format="PNG", optimize=True)
    print(f"Generated {tight_out_path} ({tight_w}x{tight_h})")

    target_max = round(tile_size * 0.90)  # ~770 px
    scale = min(target_max / lw, target_max / lh)
    new_w = round(lw * scale)
    new_h = round(lh * scale)
    logo_resized = logo.resize((new_w, new_h), Image.Resampling.LANCZOS)
    logo_resized = logo_resized.filter(ImageFilter.UnsharpMask(radius=1.4, percent=110, threshold=4))

    paste_x = (canvas_size - new_w) // 2
    paste_y = (canvas_size - new_h) // 2

    final_img = Image.alpha_composite(shadow_layer, tile)
    final_img = Image.alpha_composite(final_img, border_layer)
    final_img.paste(logo_resized, (paste_x, paste_y), logo_resized)
    final_img.save(out_path, format="PNG", optimize=True)
    print(f"Generated {out_path} ({final_img.size[0]}x{final_img.size[1]}), logo={new_w}x{new_h}")

    # Generate multi-resolution Windows ICO (minimal margin, per-size supersampled)
    win_sizes = [256, 128, 64, 48, 32, 24, 16]
    win_frames = [build_windows_tile(logo, s) for s in win_sizes]
    win_frames[0].save(
        ico_out_path,
        format="ICO",
        append_images=win_frames[1:],
        sizes=[(s, s) for s in win_sizes],
    )
    check = Image.open(ico_out_path)
    print(f"Generated {ico_out_path}, sizes={sorted(check.info.get('sizes', []), reverse=True)}")


if __name__ == "__main__":
    main()
