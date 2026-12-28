// WebAssembly version for Nest Studio. No access to system files.
using System.Runtime.InteropServices.JavaScript;
using System;
using System.IO;
using System.Linq;
using System.Text;
using ACadSharp;
using ACadSharp.Entities;
using ACadSharp.IO;

public static partial class ReportDwg
{
    // Before the 2007 format, DWG text uses a Windows code page. Keep
    // Chinese in GBK and use CAD escapes for characters such as the ³ in m³
    // that Windows would otherwise silently approximate with another glyph.
    private static string LegacyText(string text, Encoding encoding)
    {
        if (encoding.GetString(encoding.GetBytes(text)) == text) return text;
        var result = new StringBuilder(text.Length);
        foreach (char c in text)
        {
            var s = c.ToString();
            if (!char.IsSurrogate(c) && encoding.GetString(encoding.GetBytes(s)) == s)
                result.Append(c);
            else
                result.Append(@"\U+").Append(((int)c).ToString("X4"));
        }
        return result.ToString();
    }

    // Cutting drawings must never contain the report frames or table lines.
    private static bool IsSheet(CadDocument drawing)
    {
        int sheets = 0, credits = 0;
        foreach (var entity in drawing.Entities)
        {
            var layer = entity.Layer.Name;
            if (layer == "SPARROW_INFO" && entity is TextEntity)
            {
                credits++;
                continue;
            }
            var ring = entity as LwPolyline;
            if (ring == null || !ring.IsClosed || ring.Vertices.Count < 3) return false;
            if (layer == "SPARROW_SHEET") sheets++;
            else if (layer != "PARTS" && layer != "HOLES") return false;
        }
        return sheets == 1 && credits == 1;
    }

    private static byte[] ConvertDrawing(ACadVersion format, bool sheet, byte[] source)
    {
        CadDocument drawing;
        using (var input = new MemoryStream())
        {
            input.Write(source, 0, source.Length);
            input.Position = 0;
            drawing = DxfReader.Read(input, new DxfReaderConfiguration { Failsafe = false });
        }
        if ((int)drawing.Header.InsUnits != 4) throw new InvalidDataException("Input geometry failed validation.");
        if (sheet)
        {
            if (!IsSheet(drawing)) throw new InvalidDataException("Input geometry failed validation.");
        }
        else if (!drawing.Entities.Any(e => e.Layer.Name == "REPORT_FRAME") ||
                 drawing.Entities.Any(e => !(e is Line || e is LwPolyline || e is TextEntity || e is Hatch)))
            throw new InvalidDataException("Input geometry failed validation.");

        // The lightweight DXF writer omits standard DWG dictionaries such
        // as the current multiline style. Supply them without remapping geometry.
        drawing.CreateDefaults();
        drawing.Header.Version = format;
        if (format == ACadVersion.AC1018)
        {
            drawing.Header.CodePage = "ANSI_936";
            var encoding = Encoding.GetEncoding(936);
            foreach (var text in drawing.Entities.OfType<TextEntity>())
                text.Value = LegacyText(text.Value, encoding);
        }
        byte[] result;
        using (var stream = new MemoryStream())
        {
            DwgWriter.Write(stream, drawing);
            result = stream.ToArray();
        }

        // Do not offer a broken/partial drawing for download. Read the DWG
        // back strictly and verify the entity counts on every exported layer.
        using (var stream = new MemoryStream(result, false))
        {
            var check = DwgReader.Read(stream, new DwgReaderConfiguration { Failsafe = false });
            if (check.Header.Version != format || check.Header.InsUnits != drawing.Header.InsUnits ||
                !Inventory(check).SequenceEqual(Inventory(drawing)) || (sheet && !IsSheet(check)))
                throw new InvalidDataException("Verification of DWG failed.");
        }
        return result;
    }

    private static string[] Inventory(CadDocument doc)
    {
        return doc.Entities.GroupBy(e => e.Layer.Name + "/" + e.GetType().Name)
            .Select(g => g.Key + "/" + g.Count()).OrderBy(s => s, StringComparer.Ordinal).ToArray();
    }


    [JSExport]
    public static byte[] Export(string code, bool sheet, byte[] data)
    {
        if (data == null || data.Length < 32 || data.Length > 64 * 1024 * 1024)
            throw new ArgumentException("Invalid DXF size.");
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        ACadVersion format = code switch
        {
            "AC1032" => ACadVersion.AC1032,
            "AC1027" => ACadVersion.AC1027,
            "AC1024" => ACadVersion.AC1024,
            "AC1021" => ACadVersion.AC1021,
            "AC1018" => ACadVersion.AC1018,
            _ => throw new ArgumentException("Unsupported DWG version.")
        };
        return ConvertDrawing(format, sheet, data);
    }
    public static void Main() { }
}
