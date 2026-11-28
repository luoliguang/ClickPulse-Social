"""Build Windows installer from an already-packaged portable bundle."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tomllib
import zipfile


def find_iscc():
    """Locate Inno Setup compiler."""
    # Check PATH first
    iscc = shutil.which('iscc')
    if iscc:
        return iscc
    # Common installation paths (GitHub Windows runners, standard installs)
    candidates = [
        Path('C:/Program Files (x86)/Inno Setup 6/ISCC.exe'),
        Path('C:/Program Files/Inno Setup 6/ISCC.exe'),
    ]
    for base in (os.environ.get('PROGRAMFILES(X86)'), os.environ.get('PROGRAMFILES'), os.environ.get('ProgramFiles(x86)'), os.environ.get('ProgramFiles')):
        if base:
            candidates.append(Path(base) / 'Inno Setup 6' / 'ISCC.exe')
    for candidate in candidates:
        if candidate.is_file():
            return str(candidate)
    return None


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--version', help='Package version (default: read from Cargo.toml)')
parser.add_argument('--source-bundle', type=Path, help='Path to extracted portable bundle directory')
parser.add_argument('--source-zip', type=Path, help='Path to portable ZIP to extract')
args = parser.parse_args()

root = Path(__file__).resolve().parent.parent
os.chdir(root)

if args.version:
    version = args.version
else:
    version = tomllib.loads((root/'Cargo.toml').read_text(encoding='utf-8'))['package']['version']

name = f'ClickPulse-{version}-windows-x64'
dist = root/'dist'
dist.mkdir(exist_ok=True)

# Prepare source bundle for installer
if args.source_bundle:
    if not args.source_bundle.is_dir():
        raise SystemExit(f'Source bundle directory not found: {args.source_bundle}')
    source_dir = args.source_bundle
    cleanup_source = False
elif args.source_zip:
    if not args.source_zip.is_file():
        raise SystemExit(f'Source ZIP not found: {args.source_zip}')
    # Extract to temporary directory
    temp_extract = dist/'.installer-source'
    if temp_extract.exists():
        shutil.rmtree(temp_extract)
    temp_extract.mkdir()
    with zipfile.ZipFile(args.source_zip) as archive:
        archive.extractall(temp_extract)
    source_dir = temp_extract/name
    if not source_dir.is_dir():
        raise SystemExit(f'Expected {name}/ in portable ZIP')
    cleanup_source = True
else:
    # Look for existing portable ZIP in dist/
    portable_zip = dist/(name+'.zip')
    if not portable_zip.is_file():
        raise SystemExit(f'Portable ZIP not found: {portable_zip}\nBuild it first with: python scripts/package_windows.py')
    temp_extract = dist/'.installer-source'
    if temp_extract.exists():
        shutil.rmtree(temp_extract)
    temp_extract.mkdir()
    with zipfile.ZipFile(portable_zip) as archive:
        archive.extractall(temp_extract)
    source_dir = temp_extract/name
    if not source_dir.is_dir():
        raise SystemExit(f'Expected {name}/ in {portable_zip.name}')
    cleanup_source = True

try:
    # Verify required files
    required = ['ClickPulse.exe', 'WebView2Loader.dll', 'LICENSE.txt', 'THIRD-PARTY-NOTICES.txt', 'README.txt']
    for file in required:
        if not (source_dir/file).is_file():
            raise SystemExit(f'Missing required file in bundle: {file}')
    
    # Find Inno Setup compiler
    iscc = find_iscc()
    if not iscc:
        raise SystemExit('Inno Setup compiler (iscc.exe) not found.\nInstall from https://jrsoftware.org/isdl.php or ensure it is in PATH.')
    
    # Prepare output
    output_name = f'{name}-setup'
    output_exe = dist/(output_name+'.exe')
    if output_exe.exists():
        output_exe.unlink()
    
    icon_file = root/'assets/windows/ClickPulse.ico'
    if not icon_file.is_file():
        raise SystemExit(f'Setup icon not found: {icon_file}')
    
    # Build installer with Inno Setup
    iss_script = root/'assets/windows/setup.iss'
    if not iss_script.is_file():
        raise SystemExit(f'Inno Setup script not found: {iss_script}')
    
    iscc_command = [
        iscc,
        f'/DAppVersion={version}',
        f'/DAppSourceDir={source_dir.resolve()}',
        f'/DOutputDir={dist.resolve()}',
        f'/DOutputBaseFilename={output_name}',
        f'/DSetupIconFile={icon_file.resolve()}',
        str(iss_script)
    ]
    
    print(f'Building Windows installer with Inno Setup...')
    result = subprocess.run(iscc_command, capture_output=True, text=True, encoding='utf-8', errors='replace')
    if result.returncode != 0:
        print(result.stdout, file=sys.stderr)
        print(result.stderr, file=sys.stderr)
        raise SystemExit(f'Inno Setup compilation failed with exit code {result.returncode}')
    
    if not output_exe.is_file():
        raise SystemExit(f'Installer was not created: {output_exe}')
    
    # Generate SHA256
    sha = hashlib.sha256(output_exe.read_bytes()).hexdigest()
    output_exe.with_suffix('.exe.sha256').write_text(sha+'  '+output_exe.name+'\n')
    
    print(f'Windows installer: {output_exe}')
    print(f'SHA256: {sha}')
    print(f'Size: {output_exe.stat().st_size:,} bytes')

finally:
    if cleanup_source and temp_extract.exists():
        shutil.rmtree(temp_extract)
