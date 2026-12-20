"""Run with python -m unittest discover -s tests -p test_mapy_release.py."""
from io import BytesIO
import json
import re
import unittest
from zipfile import ZipFile

from pripravit_mapy import CONFIG, ROOT, SITE, origin_for, web_zip


class MapyReleaseTest(unittest.TestCase):
    def test_origin_matches_browser_and_rejects_broad_or_ambiguous_values(self):
        for host, expected in [(SITE, 'https://' + SITE), ('PUR.example:443', 'https://pur.example'),
                               ('localhost:80', 'http://localhost'), ('127.0.0.1:8770', 'http://127.0.0.1:8770')]:
            self.assertEqual(origin_for(host), expected)
        for host in ['', '*', '*.example.com', 'https://pur.example', 'user@pur.example', 'pur.example/x',
                     'x.example:0', 'x.example:65536', 'x.example:0123', 'pur.example?x=3', 'localhost.evil/']:
            with self.assertRaises(ValueError):
                origin_for(host)
        for key in ['', ' ', 'a\nb', 'a b']:
            with self.assertRaises(ValueError):
                web_zip(SITE, key)

    def test_only_the_deployable_config_contains_the_key_and_rotations_update_the_worker(self):
        key = 'synthetic-public-map-key'
        blank = (ROOT / CONFIG).read_bytes()
        with ZipFile(BytesIO(web_zip(SITE, key))) as first, ZipFile(BytesIO(web_zip(SITE, 'test-two'))) as second:
            self.assertIsNone(first.testzip())
            self.assertFalse(any(name.startswith(('tests/', 'docs/', '.')) or name.endswith(('.py', '.zip'))
                                 for name in first.namelist()))
            self.assertEqual([name for name in first.namelist() if key.encode() in first.read(name)], [CONFIG])
            config = json.loads(first.read(CONFIG).decode().split(' = ', 1)[1].rstrip(';\n'))
            self.assertEqual(config, {'origin': 'https://' + SITE, 'apiKey': key})
            self.assertNotEqual(first.read('sw.js'), second.read('sw.js'))
            for name in re.findall(r'(?:src|href)="\./([^"]+)"', first.read('index.html').decode()):
                self.assertIn(name, first.namelist())
            self.assertIn('public/pdf/offer-model-pdf.js', first.namelist())
            self.assertIn('public/pdf/vfs_fonts.js', first.namelist())
        self.assertIn(b'PUR_MAPY_CONFIG = null;', blank)
        self.assertEqual((ROOT / CONFIG).read_bytes(), blank)
