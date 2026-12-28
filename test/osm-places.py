"""Run with Python 3 and uv. The fixture is synthetic and does not require map downloads."""
import json
from pathlib import Path
import subprocess
import tempfile
import unittest


class ImportTest(unittest.TestCase):
    def test_geometry_and_attribution(self):
        with tempfile.TemporaryDirectory() as work:
            source = Path(work) / "example.osm"
            source.write_text("""<osm version="0.6">
<node id="1" lat="30" lon="120"><tag k="name" v="Arcade"/><tag k="tourism" v="museum"/>
<tag k="addr:housenumber" v="12"/><tag k="alt_name" v="Old Arcade"/></node>
<node id="2" lat="30" lon="120.01"/>
<node id="3" lat="30.02" lon="120.01"/>
<node id="4" lat="30.02" lon="120"/>
<node id="5" lat="30" lon="120.01"/>
<node id="6" lat="31" lon="121"><tag k="name" v="Distant"/><tag k="tourism" v="museum"/></node>
<way id="7"><nd ref="1"/><nd ref="2"/><tag k="name" v="中路"/><tag k="highway" v="secondary"/></way>
<way id="8"><nd ref="2"/><nd ref="3"/><tag k="name" v="东路"/><tag k="highway" v="primary"/></way>
<way id="9"><nd ref="5"/><nd ref="4"/><tag k="name" v="高架"/><tag k="highway" v="primary"/></way>
<way id="10"><nd ref="1"/><nd ref="2"/><nd ref="3"/><nd ref="4"/><nd ref="1"/>
<tag k="name" v="Hall"/><tag k="building" v="yes"/></way>
</osm>""", encoding="utf8")
            out = Path(work) / "test.places.json"
            script = Path(__file__).resolve().parents[1] / "scripts/osm-places.py"
            args = ["uv", "run", script, source, out, "--city", "样例城", "--region", "mainland",
                    "--bounds", "119.9", "29.9", "120.1", "30.1"]
            subprocess.run(args, check=True)
            data = json.loads(out.read_text(encoding="utf8"))
            self.assertEqual(data["city"], "样例城")
            arcade, hall, crossing = data["points"]
            self.assertEqual(arcade["aliases"], ["Old Arcade"])
            self.assertEqual(arcade["houseNumber"], "12")
            self.assertAlmostEqual(hall["WGS84"]["lon"], 120.005)
            self.assertAlmostEqual(hall["WGS84"]["lat"], 30.01)
            self.assertEqual(crossing["kind"], "intersection")
            self.assertEqual(crossing["WGS84"]["url"], "https://www.openstreetmap.org/node/2")
            for item in data["points"]:
                self.assertNotIn("GCJ02", item)
                self.assertEqual(item["WGS84"]["license"], "ODbL-1.0")
            self.assertNotEqual(subprocess.run(args, capture_output=True).returncode, 0)


if __name__ == "__main__":
    unittest.main()
