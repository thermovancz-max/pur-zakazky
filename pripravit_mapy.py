"""Create a static PUR release with a dedicated public Mapy.com web key."""
from io import BytesIO
import json
from pathlib import Path
import re
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent
SITE = 'pur-kalkulacka-test-petrikoll.petrikol.chatgpt.site'
CONFIG = 'js/mapy-config.js'
# Only runtime files belong in a public release, even in a working directory
# containing private exports, old ZIPs, local configuration or test fixtures.
FILES = (
    'index.html', '_headers', 'robots.txt', 'manifest.webmanifest', 'sw.js',
    'styles.css', 'workspace.css', 'client.css', 'offer.css', 'jobs.css', 'navigation.css', 'contract-template.css',
    'js/route-start.js', 'js/navigation.js', 'js/contract-template.js',
    'js/order-store.js', 'js/orders.js',
    'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable.png',
    'js/app.js', 'js/calculator.js', 'js/customer-contact.js', 'js/storage.js', 'js/workspace-sync.js', 'js/offers.js',
    'js/backup.js', 'js/offer-numbers.js',
    'js/maps.js', 'js/routing.js', CONFIG, 'public/mapy/logo.svg',
    'public/pdf/offer-model-pdf.js', 'public/pdf/offer-pdf.js',
    'public/pdf/pdfmake.min.js', 'public/pdf/pdfmake-LICENSE.txt',
    'public/pdf/vfs_fonts.js', 'public/pdf/roboto-LICENSE.txt',
)


def origin_for(host):
    host = host.strip().lower()
    name, separator, port = host.partition(':')
    local = name in ('127.0.0.1', 'localhost')
    if (len(name) > 253 or not all(re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label)
                                  for label in name.split('.'))
            or (not local and ('.' not in name or name.split('.')[-1].isdigit()))
            or (separator and (not re.fullmatch(r'[1-9][0-9]{0,4}', port) or int(port) > 65535))):
        raise ValueError('Zadejte přesnou doménu bez https://, lomítek a hvězdiček. Port je volitelný.')
    suffix = '' if port == ('80' if local else '443') else separator + port
    return ('http://' if local else 'https://') + name + suffix


def web_zip(host, key):
    origin = origin_for(host)
    key = key.strip()
    if not re.fullmatch(r'[\x21-\x7e]+', key):
        raise ValueError('Vložte platný webový klíč Mapy.com bez mezer.')
    config = json.dumps({'origin': origin, 'apiKey': key})
    buffer = BytesIO()
    with ZipFile(buffer, 'w', compression=ZIP_DEFLATED) as archive:
        for path in FILES:
            if path == CONFIG:
                data = ('globalThis.PUR_MAPY_CONFIG = ' + config + ';\n').encode()
            elif path == 'sw.js':
                # Every key rotation must also update already installed PWAs.
                worker = (ROOT / path).read_text(encoding='utf-8')
                worker, count = re.subn(r"(?m)^(const RELEASE = '[^']+)';$",
                                        rf"\1-{uuid4().hex[:12]}';", worker)
                if count != 1:
                    raise ValueError('Nelze připravit aktualizaci PWA. Zkontrolujte sw.js.')
                data = worker.encode()
            else:
                data = (ROOT / path).read_bytes()
            archive.writestr(path, data)
    return buffer.getvalue()


def main():
    import tkinter as tk
    from tkinter import filedialog, messagebox, ttk

    win = tk.Tk()
    win.title('PUR  •  Mapy.com pro pracovníky')
    win.resizable(False, False)
    panel = ttk.Frame(win, padding=20)
    panel.grid()
    ttk.Label(panel, text='Společný klíč pro výpočet dojezdu',
              font=('Segoe UI', 13, 'bold'), foreground='#163e29').grid(sticky='w')
    ttk.Label(panel, text='V účtu Mapy.com povolte jen Geocoding a Routing.\n'
              'Do omezení HTTP refererů vložte stejnou doménu jako níže.').grid(sticky='w', pady=(6, 14))
    ttk.Label(panel, text='Doména kalkulačky').grid(sticky='w')
    host = ttk.Entry(panel, width=62)
    host.insert(0, SITE)
    host.grid(sticky='ew', pady=(3, 10))
    ttk.Label(panel, text='Veřejný webový klíč pro tuto doménu').grid(sticky='w')
    key = ttk.Entry(panel, show='•')
    key.grid(sticky='ew', pady=(3, 10))
    ttk.Label(panel, text='Klíč bude přístupný návštěvníkům webu. Tento krok vytvoří\n'
              'pouze místní ZIP. Zdrojové soubory i běžící web zůstanou beze změny.').grid(sticky='w')

    def save():
        try:
            content = web_zip(host.get(), key.get())
            path = filedialog.asksaveasfilename(title='Uložit webový balíček',
                       initialfile='PUR-mapy-web.zip', defaultextension='.zip', filetypes=[('ZIP', '*.zip')])
            if not path:
                return
            with Path(path).open('xb') as target:
                target.write(content)
        except FileExistsError:
            messagebox.showerror('Soubor už existuje', 'Zvolte prosím nový název pro webový balíček.')
            return
        except (ValueError, OSError) as exc:
            messagebox.showerror('Balíček se nepodařilo vytvořit', str(exc))
            return
        key.delete(0, 'end')
        messagebox.showinfo('Hotovo', 'Webový balíček je uložený v počítači.\n' + path)
        win.destroy()

    ttk.Button(panel, text='Vytvořit ZIP pro web', command=save).grid(sticky='e', pady=(16, 0))
    key.focus_set()
    win.mainloop()


if __name__ == '__main__':
    main()
