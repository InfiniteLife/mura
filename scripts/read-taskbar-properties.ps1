param([Parameter(Mandatory = $true)][long]$WindowHandle)
$ErrorActionPreference = 'Stop'
# Read Windows' actual window property store; do not pin/unpin or operate the user's taskbar.
# Keys: https://learn.microsoft.com/en-us/windows/win32/properties/props-system-appusermodel-relaunchcommand
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class MuraWindowProperties {
    [StructLayout(LayoutKind.Sequential)] public struct Key { public Guid Format; public uint Id; }
    [StructLayout(LayoutKind.Explicit, Size = 24)] public struct Value {
        [FieldOffset(0)] public ushort Type;
        [FieldOffset(8)] public IntPtr Text;
    }
    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface Store {
        void GetCount(out uint count);
        void GetAt(uint index, out Key key);
        void GetValue(ref Key key, out Value value);
        void SetValue(ref Key key, ref Value value);
        void Commit();
    }
    [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr window, ref Guid iid, out Store store);
    [DllImport("ole32.dll")] static extern int PropVariantClear(ref Value value);
    public static string Read(long window, uint id) {
        var iid = typeof(Store).GUID;
        Store store;
        Marshal.ThrowExceptionForHR(SHGetPropertyStoreForWindow(new IntPtr(window), ref iid, out store));
        try {
            var key = new Key { Format = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), Id = id };
            Value value;
            store.GetValue(ref key, out value);
            try {
                if (value.Type == 0) return null;
                if (value.Type != 31) throw new InvalidOperationException("Expected a string window property");
                return Marshal.PtrToStringUni(value.Text);
            } finally { PropVariantClear(ref value); }
        } finally { Marshal.ReleaseComObject(store); }
    }
}
'@
[ordered]@{
    command = [MuraWindowProperties]::Read($WindowHandle, 2)
    icon = [MuraWindowProperties]::Read($WindowHandle, 3)
    name = [MuraWindowProperties]::Read($WindowHandle, 4)
    appId = [MuraWindowProperties]::Read($WindowHandle, 5)
} | ConvertTo-Json -Compress
