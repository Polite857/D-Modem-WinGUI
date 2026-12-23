# com2com (com0com 3.0.0.0) payload sources

- Driver files (com0com.sys / com0com.cat / com0com.inf / cncport.cat / cncport.inf / comport.cat / comport.inf)
  come from the Microsoft Update Catalog driver update "Vyacheslav Frolov - CNCPorts / Ports - 3.0.0.0",
  published 2015-10-09 (WHCP/Attestation signed by Microsoft Windows Hardware Compatibility Publisher).
  Catalog search: https://www.catalog.update.microsoft.com/Search.aspx?q=Vyacheslav%20Frolov
  Downloaded AMD64 catalog update ID (CNCPorts/Ports share the same CAB):
  99f779ef-7895-41bd-9d2b-4fb94c5be54f (Ports, AMD64, 113 KB)
  8b7ac115-c76c-40be-8e5b-126f2a24c282 (CNCPorts, AMD64, 113 KB)
  CAB URL: https://catalog.s.download.windowsupdate.com/d/msdownload/update/driver/drvs/2017/03/
           3a6be190-78d5-4d50-8a7d-b957789491d3_1e751599f18446e50375e85c981a9cb7215ba282.cab
  CAB SHA-256: see research notes.
  Only the com0com-related files were extracted from the CAB; the unrelated NLudp files were not included.
- User-mode tools setupc.exe and setup.dll are from the official signed com0com 3.0.0.0 package
  (https://sourceforge.net/projects/com0com/files/com0com/3.0.0.0/com0com-3.0.0.0-i386-and-x64-signed.zip).
  They were taken from the already-installed copy at C:\Program Files (x86)\com0com (Authenticode: CyberCircuits, valid).
- com0com is GPL-licensed (see the com0com ReadMe.txt in its distribution).
