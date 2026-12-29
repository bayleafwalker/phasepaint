"""Offline diagnostic regressions on the three actual failures."""
from pathlib import Path
import unittest
from kit import advice, check, guided
from replay import run, unpack
from task import tasks

def body(name):
    return Path('bodies','blood-'+name+'.txt').read_text()

class Kit(unittest.TestCase):
    def test_saved_fixture_replay(self):
        # Keep the original and guided samples tied to the same guarded oracle
        # used by replay.py. The three historical compiler failures are part of
        # the fixture set; all other saved bodies must pass their output check.
        fixtures = sorted(Path('bodies').glob('*.txt'))
        self.assertTrue(fixtures)
        rejected = {'blood-wrap', 'blood-wrap-2', 'blood-validate'}
        for fixture in fixtures:
            name = fixture.stem
            with self.subTest(fixture=name):
                _, ok, report = run(name, body=fixture.read_text())
                self.assertEqual(ok, name not in rejected, report)

    def test_repairs(self):
        for name,line,hint in [
            ('validate',2,'offsets[i].to_u64()'),
            ('wrap',2,'keys[i] directly'),
            ('wrap-2',3,'0xffffff00u32')
        ]:
            with self.subTest(name=name):
                ok,report=check(body(name))
                self.assertFalse(ok)
                self.assertIn(f'Body line {line},',advice(report))
                self.assertIn(hint,advice(report))
        self.assertEqual(advice('unknown diagnostic'),'')
        self.assertEqual(advice('invalid_operator u32 !'),'')
        self.assertEqual(advice('src/grain.blood:7:3 invalid_operator u32 !='),
                         'Body line 3, column 3.')

    def test_examples(self):
        ok,report=check('''for i in 0..keys.len() {
    let slot = offsets[i].to_u64()
    if slot >= pixels.len() { return }
    let upper = keys[i] & 0xffffff00u32
    pixels[slot] = upper
}
''')
        self.assertTrue(ok,report)
        for task,spec in tasks.items():
            for lang in ['rust','blood']:
                self.assertTrue(guided(lang,task).endswith(spec+'\n'))
            ok,report=check(body(task+'-guided'))
            self.assertTrue(ok,report)

    def test_fences(self):
        for lang in ['rust','blood']:
            for tag in ['',lang]:
                self.assertEqual(unpack(lang,'```'+tag+'\ncode\n```\n'),'code\n')
        for s in ['plain','```\ncode','```rust\ncode\n```','prose\n```\ncode\n```']:
            self.assertEqual(unpack('blood',s),s)

    def test_type_correct_wrong_answer(self):
        broken=body('wrap-guided').replace('0xfffffff0u32','0x00000000u32')
        self.assertTrue(check(broken)[0])
        _,ok,report=run('blood-wrap',body=broken)
        self.assertFalse(ok)
        self.assertIn('mismatch at word',report)

if __name__=='__main__':
    unittest.main()
