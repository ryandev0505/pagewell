# Makes e2e/fixtures/locked.pdf: the first two pages of sample.pdf, locked by the
# password "pagewell" (AES-128), as a PDF someone sends with a password on it.
# Needs pypdf (pip install pypdf); run from the repository's root:
#   python scripts/make-locked-pdf.py
from pypdf import PdfReader, PdfWriter

reader = PdfReader('e2e/fixtures/sample.pdf')
writer = PdfWriter()
for page in reader.pages[:2]:
    writer.add_page(page)
writer.add_metadata({'/Title': 'Pagewell Locked PDF', '/Author': 'Lewis Carroll'})
writer.encrypt(user_password='pagewell', owner_password='pagewell-owner', algorithm='AES-128')
writer.write('e2e/fixtures/locked.pdf')
