"""Generate a small Windows AMD64 COFF resource file using the standard library."""
from binascii import crc32
from struct import pack, pack_into
from zlib import compress

APP_MANIFEST = b"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity version="1.0.0.0" processorArchitecture="amd64" name="NestStudio.CAD.Portable" type="win32"/>
  <description>Nest Studio CAD</description>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges>
    <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
  </requestedPrivileges></security></trustInfo>
  <dependency><dependentAssembly>
    <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="amd64" publicKeyToken="6595b64144ccf1df" language="*"/>
  </dependentAssembly></dependency>
  <application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings>
    <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true</dpiAware>
  </windowsSettings></application>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application>
    <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
  </application></compatibility>
</assembly>"""


def icon(size):
    """The N in the CAD header, with reversed colors for Windows Explorer."""
    def pixel(x, y):
        if max(0, abs(x-10)-7)**2 + max(0, abs(y-10)-7)**2 > 9:
            return (0, 0, 0, 0)
        if 4 <= y < 16 and (3 <= x < 6 or 14 <= x < 17 or (6 <= x < 14 and -2 <= y-x < 2)):
            return (255, 255, 255, 255)
        if 8 <= x < 12 and (4 <= y < x-4 or x+4 <= y < 16):
            return (85, 219, 189, 255)
        return (33, 84, 154, 255)

    def chunk(key, data):
        return pack(">I", len(data)) + key + data + pack(">I", crc32(key + data))

    lines = bytearray()
    scale = 4 if size <= 64 else 2
    step = 20 / (size * scale)
    for row in range(size):
        lines.append(0)
        for col in range(size):
            samples = [pixel((col*scale+i+.5)*step, (row*scale+j+.5)*step)
                       for i in range(scale) for j in range(scale)]
            solid = [p for p in samples if p[3]]
            lines.extend(sum(p[c] for p in solid) // max(1, len(solid)) for c in range(3))
            lines.append(round(255*len(solid)/len(samples)))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", pack(">2I5B", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", compress(lines, 9)) + chunk(b"IEND", b""))


def align(data):
    return data + b"\0" * (-len(data) % 4)


def version():
    def wide(text):
        return (text + "\0").encode("utf-16le")

    def block(key, value=b"", children=(), binary=False):
        length = len(value) if binary else len(value)//2
        raw = align(pack("<HHH", 0, length, int(not binary)) + wide(key)) + value
        for child in children:
            raw = align(raw) + child
        return pack("<H", len(raw)) + raw[2:]

    fields = {
        "FileDescription": "Nest Studio CAD 本机版",
        "FileVersion": "1.0.0.0",
        "InternalName": "Nest-Studio-CAD",
        "OriginalFilename": "Nest-Studio-CAD.exe",
        "ProductName": "Nest Studio CAD",
        "ProductVersion": "1.0",
    }
    info = block("080404B0", children=[block(key, wide(v)) for key, v in fields.items()])
    translation = block("Translation", pack("<HH", 0x0804, 1200), binary=True)
    fixed = pack("<13I", 0xfeef04bd, 0x10000, 0x10000, 0, 0x10000, 0,
                 0x3f, 0, 0x40004, 1, 0, 0, 0)
    return block("VS_VERSION_INFO", fixed, [block("StringFileInfo", children=[info]),
                 block("VarFileInfo", children=[translation])], True)


def resource_object():
    sizes = [16, 20, 24, 32, 40, 44, 48, 64, 128, 256]
    images = {i: icon(size) for i, size in enumerate(sizes, 1)}
    group = pack("<HHH", 0, 1, len(sizes)) + b"".join(
        pack("<4BHHIH", size % 256, size % 256, 0, 0, 1, 32, len(images[i]), i)
        for i, size in enumerate(sizes, 1))
    entries = {3: images, 14: {1: group}, 16: {1: version()}, 24: {1: APP_MANIFEST}}
    section = bytearray()
    refs = []

    def directory(children, level):
        start = len(section)
        section.extend(pack("<II4H", 0, 0, 0, 0, 0, len(children)))
        section.extend(b"\0" * 8 * len(children))
        for i, (key, item) in enumerate(sorted(children.items())):
            offset = len(section)
            if level < 2:
                directory(item if level == 0 else {0: item}, level+1)
                offset |= 1 << 31
            else:
                refs.append(offset)
                section.extend(pack("<4I", offset+16, len(item), 0, 0))
                section.extend(align(item))
            pack_into("<II", section, start+16+8*i, key, offset)

    directory(entries, 0)
    # IMAGE_REL_AMD64_ADDR32NB at each resource data RVA, for the Go PE linker.
    relocs = b"".join(pack("<IIH", offset, 0, 3) for offset in refs)
    symbols = pack("<8sIhHBB", b".rsrc", 0, 1, 0, 3, 1)
    symbols += pack("<IHHIhB3x", len(section), len(refs), 0, 0, 0, 0)
    header = pack("<HHIIIHH", 0x8664, 1, 0, 60+len(section)+len(relocs), 2, 0, 0)
    rsrc = pack("<8s6I2HI", b".rsrc", 0, 0, len(section), 60, 60+len(section), 0,
                len(refs), 0, 0x40300040)
    return header + rsrc + section + relocs + symbols + pack("<I", 4)
