import os
import sys
from PIL import Image, ImageChops, ImageFilter

# --------------------
# outline generator
# --------------------

def odd_size(radius):
    return max(3, int(radius) * 2 + 1)


def make_outlined(img, inner_color, outer_color, thickness=12):
    rgba = img.convert("RGBA")
    pad = thickness + 6
    w, h = rgba.size
    canvas = Image.new("RGBA", (w + pad * 2, h + pad * 2), (0, 0, 0, 0))
    canvas.paste(rgba, (pad, pad), rgba)

    alpha = canvas.split()[3]
    # dilate alpha mask for thick outline and subtle outer hairline for board contrast
    inner_mask = alpha.filter(ImageFilter.MaxFilter(odd_size(thickness)))
    outer_mask = alpha.filter(ImageFilter.MaxFilter(odd_size(thickness + 2)))

    out = Image.new("RGBA", canvas.size, (0, 0, 0, 0))

    outer_layer = Image.new("RGBA", canvas.size, outer_color)
    out.paste(outer_layer, (0, 0), outer_mask)

    inner_layer = Image.new("RGBA", canvas.size, inner_color)
    out.paste(inner_layer, (0, 0), inner_mask)

    out.paste(canvas, (0, 0), canvas)
    return out


def generate_team_variants(src_path, out_dir=None, base_name=None, thickness=12):
    if not os.path.isfile(src_path):
        print(f"error: image not found at {src_path}")
        return False

    if out_dir is None:
        out_dir = os.path.dirname(os.path.abspath(src_path))
    os.makedirs(out_dir, exist_ok=True)

    if base_name is None:
        base_name = os.path.splitext(os.path.basename(src_path))[0]

    img = Image.open(src_path)

    white_ver = make_outlined(img, (245, 243, 238, 255), (28, 24, 20, 220), thickness=thickness)
    black_ver = make_outlined(img, (22, 20, 18, 255), (235, 232, 224, 200), thickness=thickness)

    w_path = os.path.join(out_dir, f"w_{base_name}.png")
    b_path = os.path.join(out_dir, f"b_{base_name}.png")
    white_ver.save(w_path, "PNG")
    black_ver.save(b_path, "PNG")

    print(f"created {w_path}")
    print(f"created {b_path}")
    return True


def main():
    if len(sys.argv) < 2:
        print("usage: python forgotcolors.py <input_image> [output_dir] [base_name]")
        sys.exit(1)
    src = sys.argv[1]
    out_dir = sys.argv[2] if len(sys.argv) >= 3 else None
    base = sys.argv[3] if len(sys.argv) >= 4 else None
    ok = generate_team_variants(src, out_dir, base)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
