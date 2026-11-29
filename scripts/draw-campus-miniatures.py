from pathlib import Path

from PIL import Image, ImageDraw


WIDTH, HEIGHT, SCALE = 160, 140, 3
OUTLINE = "#465747"


def miniature():
    image = Image.new("RGBA", (WIDTH * SCALE, HEIGHT * SCALE))
    draw = ImageDraw.Draw(image)

    def polygon(points, color, outline=None):
        pixels = [(round(x * SCALE), round(y * SCALE)) for x, y in points]
        draw.polygon(pixels, fill=color)
        if outline:
            draw.line(pixels + [pixels[0]], fill=outline, width=2 * SCALE, joint="curve")

    def rect(box, color):
        draw.rectangle(tuple(round(value * SCALE) for value in box), fill=color)

    def line(points, color, width=1):
        draw.line([(round(x * SCALE), round(y * SCALE)) for x, y in points],
                  fill=color, width=round(width * SCALE), joint="curve")

    def box(x, baseline, width, depth, height, colors):
        front, side, roof = colors
        dx, dy = depth * .64, -depth * .42
        top = baseline - height
        polygon([(x + width, top), (x + width + dx, top + dy),
                 (x + width + dx, baseline + dy), (x + width, baseline)], side, OUTLINE)
        polygon([(x, top), (x + width, top), (x + width + dx, top + dy),
                 (x + dx, top + dy)], roof, OUTLINE)
        polygon([(x, top), (x + width, top), (x + width, baseline),
                 (x, baseline)], front, OUTLINE)
        line([(x + 2, top + 2), (x + width - 1, top + 2)], roof, 1.2)

    def ground():
        draw.ellipse((15 * SCALE, 109 * SCALE, 149 * SCALE, 131 * SCALE), fill="#425c4438")

    return image, polygon, rect, line, box, ground


def porter():
    im, poly, rect, line, box, ground = miniature()
    ground()
    box(23, 121, 92, 33, 17, ("#c6bd9b", "#a39c83", "#e6dbb6"))
    box(39, 108, 65, 26, 20, ("#5f756e", "#56675d", "#b6b5a0"))
    box(28, 92, 85, 35, 63, ("#e5ddc1", "#b2b6a0", "#faf0d2"))
    for x in range(34, 105, 10):
        rect((x, 38, x + 4, 86), "#65786d")
        for y in range(46, 86, 9):
            line([(x, y), (x + 4, y)], "#c9c9ab")
    for x in range(32, 108, 13):
        rect((x, 112, x + 7, 117), "#7b8e79")
    line([(116, 40), (131, 30), (131, 70), (116, 81)], "#e2ddc5", 2)
    return im


def math():
    im, poly, rect, line, box, ground = miniature()
    ground()
    box(12, 121, 104, 37, 23, ("#bdad8a", "#a69b80", "#e8d9ac"))
    box(18, 108, 102, 32, 70, ("#ccb996", "#ab9d84", "#f0dfb9"))
    for y in [53, 67, 81, 95]:
        rect((23, y - 2, 115, y + 7), "#e6d5ae")
        rect((24, y, 114, y + 4), "#536960")
        for x in range(35, 115, 14):
            rect((x, y - 1, x + 2, y + 5), "#b9ac89")
        line([(123, y + 2), (138, y - 7)], "#647468", 2)
    rect((60, 110, 80, 119), "#53695f")
    return im


def student_life():
    im, poly, rect, line, box, ground = miniature()
    ground()
    box(15, 117, 43, 33, 39, ("#ad674f", "#8a5244", "#d88e6e"))
    box(82, 114, 46, 27, 40, ("#b87558", "#8f5647", "#da9973"))
    box(49, 114, 48, 29, 60, ("#c48160", "#955b47", "#e5ac82"))
    box(53, 57, 40, 24, 14, ("#ce9672", "#a06e56", "#f3c99f"))
    for x in [24, 36, 89, 106]:
        rect((x, 91, x + 7, 102), "#4c6d62")
        line([(x - 2, 88), (x + 9, 88)], "#e7bd91", 2)
    rect((59, 77, 83, 112), "#47675f")
    for x in [65, 72, 79]:
        line([(x, 78), (x, 112)], "#c5b49a")
    poly([(42, 114), (99, 114), (105, 123), (37, 123)], "#d9c7a2")
    line([(42, 119), (101, 119)], "#9c9279")
    return im


def engineering():
    im, poly, rect, line, box, ground = miniature()
    ground()
    box(19, 122, 102, 35, 25, ("#c8a77f", "#9c896e", "#e2c39b"))
    box(19, 106, 56, 29, 58, ("#7bb7ac", "#51817b", "#b3cec0"))
    box(65, 106, 53, 41, 78, ("#5b958e", "#3a6764", "#b9d3c2"))
    for y in range(36, 102, 10):
        line([(69, y), (115, y)], "#c4dcca", 1.3)
        line([(121, y + 2), (139, y - 9)], "#88a99a")
    for x in [77, 88, 99, 110]:
        line([(x, 33), (x, 104)], "#d4dfc7", 1.4)
    for x in range(24, 63, 9):
        line([(x, 52), (x, 103)], "#d2dec4", 2)
    rect((42, 108, 66, 120), "#527a70")
    line([(19, 107), (115, 107)], "#ecbd76", 3)
    return im


def davis():
    im, poly, rect, line, box, ground = miniature()
    ground()
    box(13, 122, 86, 32, 42, ("#bbab8d", "#9b9079", "#e1d3b0"))
    for x in range(19, 70, 12):
        rect((x, 100, x + 6, 112), "#687e71")
    roof = [(62, 94), (66, 78), (75, 65), (88, 56), (103, 53), (115, 58), (124, 69), (130, 88)]
    rear = [(x + 13, y - 15) for x, y in roof]
    poly(rear + [(143, 105), (75, 110)], "#769892", OUTLINE)
    poly(roof + list(reversed(rear)), "#a8c9bb", OUTLINE)
    poly(roof + [(130, 119), (62, 119)], "#71a29a", OUTLINE)
    for x, y in roof[1:-1]:
        line([(x, y + 2), (x, 117)], "#dce6ce", 1.8)
        line([(x, y), (x + 13, y - 15)], "#d0dfcc", 1.3)
    for y in [87, 101, 111]:
        line([(66, y), (128, y)], "#c8dcce")
    line([(66, 82), (66, 121)], "#a25549", 3)
    line([(128, 86), (128, 120)], "#a25549", 3)
    return im


def main():
    sheet = Image.new("RGBA", (WIDTH * 5, HEIGHT))
    for index, draw_building in enumerate([porter, math, student_life, engineering, davis]):
        sheet.paste(draw_building().resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS), (WIDTH * index, 0))
    output = Path(__file__).resolve().parents[1] / "public" / "campus-miniatures.png"
    sheet.save(output, optimize=True)


if __name__ == "__main__":
    main()
