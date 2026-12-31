# Export the checked-out project without changing its sources or the Studio bundle.
param([string]$Repository=(Join-Path $PSScriptRoot '..\..\ncnn_vulkan_h3'),
  [string]$Content=(Join-Path $PSScriptRoot '..\library\workshop\content'))
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath $Repository).Path
$exe=Join-Path $root 'build\h3-ncnn-vulkan.exe'
$destination=[IO.Path]::GetFullPath((Join-Path $Content 'mod_17757120441093120676'))
if(Test-Path -LiteralPath $destination){throw "已有项目，不覆盖。请指定另一个 -Content 目录：$destination"}
if(!(Test-Path -LiteralPath $exe)){throw '请先在源项目中构建 h3-ncnn-vulkan.exe'}
if(git -C $root status --porcelain --untracked-files=no){throw '请先确认并保存上游源码修改'}
$bin=Join-Path $destination 'bin'
[IO.Directory]::CreateDirectory($bin)|Out-Null
$local=Join-Path $bin 'h3-ncnn-vulkan.exe'
$licenseDir=Join-Path $destination 'licenses'
[IO.Directory]::CreateDirectory($licenseDir)|Out-Null
$kits=(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows Kits\Installed Roots').KitsRoot10
$mt=Get-ChildItem (Join-Path $kits 'bin\*\x64\mt.exe') -File|Sort-Object FullName -Descending|Select-Object -First 1 -ExpandProperty FullName
if(!$mt){throw 'Windows SDK mt.exe is required'}
Copy-Item -LiteralPath $exe -Destination $local
$build=Join-Path $PSScriptRoot '..\.local\build'
[IO.Directory]::CreateDirectory($build)|Out-Null
$manifest=Join-Path $build 'h3.manifest'
& $mt -nologo "-inputresource:$local;#1" "-out:$manifest"
if($LASTEXITCODE){throw 'Cannot read CLI manifest'}
[xml]$xml=Get-Content -LiteralPath $manifest -Raw -Encoding utf8
$ns='urn:schemas-microsoft-com:asm.v3'
$app=$xml.SelectSingleNode("//*[local-name()='application']")
if(!$app){$app=$xml.DocumentElement.AppendChild($xml.CreateElement('application',$ns))}
$settings=$app.SelectSingleNode("*[local-name()='windowsSettings']")
if(!$settings){$settings=$app.AppendChild($xml.CreateElement('windowsSettings',$ns))}
$cp=$settings.SelectSingleNode("*[local-name()='activeCodePage']")
if(!$cp){$cp=$settings.AppendChild($xml.CreateElement('activeCodePage','http://schemas.microsoft.com/SMI/2019/WindowsSettings'))}
$cp.InnerText='UTF-8'
$xml.Save([IO.Path]::GetFullPath($manifest))
& $mt -nologo -manifest $manifest "-outputresource:$local;#1"
if($LASTEXITCODE){throw 'Cannot enable UTF-8 for CLI arguments'}
$head=git -C $root rev-parse HEAD
$origin=git -C $root remote get-url origin
$sha=(Get-FileHash -LiteralPath $exe).Hash
"MiniMax H3 ncnn Vulkan | $origin | $head`nSource binary SHA256 $sha`nStudio only adds UTF-8 activeCodePage to the Windows manifest of this copy."|Set-Content (Join-Path $destination 'NOTICE.txt') -Encoding utf8
$files=@((Get-Item (Join-Path $root 'LICENSE')))
foreach($dep in @('ncnn','ncnn/glslang','libjpeg-turbo','libpng','libvpx','libwebm','libwebp','zlib-ng','opus')){
  $files+=Get-ChildItem -LiteralPath (Join-Path $root "src/$dep") -File | Where-Object {$_.Name -match '^(COPYING|LICENSE|PATENTS|NOTICE|AUTHORS|README\.ijg)(\.|$)'}
}
foreach($f in $files){
  $name=$f.FullName.Substring($root.Length+1).Replace('\','_')
  Copy-Item -LiteralPath $f.FullName -Destination (Join-Path $licenseDir $name)
}
# Keep the upstream application sources directly readable. Vendor trees are
# stored as individual source archives at their checked-out revisions.
$vendor=Join-Path $destination 'vendor'
[IO.Directory]::CreateDirectory($vendor)|Out-Null
foreach($name in (git -C $root ls-files -- src LICENSE README.md .gitmodules)){
  $src=Join-Path $root $name
  if(!(Test-Path -LiteralPath $src -PathType Leaf)){continue}
  $out=Join-Path $destination $name
  [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($out))|Out-Null
  Copy-Item -LiteralPath $src -Destination $out
}
$lock=@()
foreach($line in (git -C $root submodule status --recursive)){
  if($line -notmatch '^ ([0-9a-f]{40}) (src/[A-Za-z0-9_.\-/]+) '){throw "子模块未就绪 $line"}
  $rev=$Matches.1
  $path=$Matches.2
  $zip=$path.Replace('/','_')+'.zip'
  git -C (Join-Path $root $path) archive --format=zip -1 "--output=$(Join-Path $vendor $zip)" $rev
  if($LASTEXITCODE){throw "导出依赖失败 $path"}
  $lock+=[PSCustomObject]@{path=$path;revision=$rev;archive=$zip}
}
$lock|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $vendor 'sources.json') -Encoding utf8
pnpm exec tsx (Join-Path $PSScriptRoot 'project-ui.mts') $destination $head
if($LASTEXITCODE){throw '项目界面或清单生成失败'}
"已生成独立项目 $destination"
