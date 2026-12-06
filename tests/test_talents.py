from analysis.talents import build_talent_tree
from analysis.macro_analyzer import analyze_skill_build


def test_clinkz_choices_are_mapped_by_id_and_tier_not_sequence():
    tree = build_talent_tree(56, [5260, 5992, 523, 495, 6620, 730, 730])
    rows = {row['level']: row for row in tree['rows']}
    assert list(rows) == [25, 20, 15, 10]
    assert rows[10]['left']['id'] == 523 and rows[10]['left']['selected']
    assert not rows[10]['right']['selected']
    assert rows[15]['right']['id'] == 5992 and rows[15]['right']['selected']
    assert rows[20]['left']['id'] == 495 and rows[20]['left']['selected']
    assert rows[25]['left']['id'] == 6620 and rows[25]['left']['selected']
    assert tree['attributes'] == 2
    assert all('{' not in option['name'] for row in tree['rows'] for option in (row['left'], row['right']))


def test_no_data_and_unknown_hero_do_not_invent_selection():
    tree = build_talent_tree(56, None)
    assert not tree['available'] and not any(row[side]['selected'] for row in tree['rows'] for side in ('left', 'right'))
    assert build_talent_tree(999999, [523])['rows'] == []


def test_talents_not_mixed_in_skill_build_even_for_low_ids():
    result = analyze_skill_build([5260, 523, 5992, 5260, 495, 730], 56)
    assert [skill['id'] for skill in result['build']] == [5260, 5260]
    assert all('Скелет' not in note for note in result['notes'])


def test_previous_patch_talents_not_misrepresented():
    tree = build_talent_tree(56, [6448])
    assert tree['other'] and tree['other'][0]['id'] == 6448
    assert not any(row[side]['selected'] for row in tree['rows'] for side in ('left', 'right'))


def test_talent_text_uses_english_ability_names():
    tree = build_talent_tree(56, [523, 6104])
    row = next(row for row in tree['rows'] if row['level'] == 10)
    assert row['left']['name'] == '-4s Skeleton Walk Cooldown'
    assert row['right']['name'] == '+1.0s Strafe Duration'
