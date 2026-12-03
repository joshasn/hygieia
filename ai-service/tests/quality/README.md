# Retrieval quality tests (real photos)

Put photos here (JPG/PNG/WebP, under 5 MB, ones you have the right to use):

```
photos/nails/   photos/lashes/   photos/tattoo/   photos/hair/
```

Optional: group by style with a subfolder (e.g. `photos/nails/french/`, `photos/nails/chrome/`); the test then checks
style-level retrieval too. Files directly in a category folder count as that category only.

Run: `.venv/bin/python -m pytest tests/quality -q -s`  (the report is printed with `-s`). Photos are git-ignored.
