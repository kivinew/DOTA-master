"""Contrast regression for the errors page in both supported themes."""
import re
from pathlib import Path


def _contrast(a, b):
    def luminance(color):
        values = [int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        linear = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in values]
        return sum(value * weight for value, weight in zip(linear, (0.2126, 0.7152, 0.0722)))
    light, dark = sorted((luminance(a), luminance(b)), reverse=True)
    return (light + 0.05) / (dark + 0.05)


def test_errors_text_has_readable_contrast_in_both_themes():
    css = (Path(__file__).resolve().parents[1] / 'static/css/errors.css').read_text(encoding='utf-8')
    dark = css.split('.errors-page {', 1)[1].split('}', 1)[0]
    light = css.split('[data-theme="light"] .errors-page {', 1)[1].split('}', 1)[0]
    for theme in (dark, light):
        tokens = dict(re.findall(r'--errors-(ink|muted|surface|inset):\s*(#[0-9a-fA-F]{6})', theme))
        for text in ('ink', 'muted'):
            for background in ('surface', 'inset'):
                assert _contrast(tokens[text], tokens[background]) >= 4.5
    assert '.errors-findings li' in css and 'font-size: 1rem' in css
    assert '@media (max-width: 700px)' in css
