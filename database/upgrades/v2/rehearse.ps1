# Run from a checkout of this release. The archive stays in the existing isolated container.
$ErrorActionPreference = 'Stop'
$container = 'reflink-v2-restore-test'
$context = 'desktop-linux'
$mode = docker --context $context inspect --format '{{.HostConfig.NetworkMode}}' $container
if ($LASTEXITCODE -ne 0 -or $mode -ne 'none') { throw 'Expected the isolated recovery container.' }

function Invoke-LocalDb {
    param([string[]]$CommandArgs)
    & docker --context $context exec $container @CommandArgs
    if ($LASTEXITCODE -ne 0) { throw 'Local rehearsal stopped at the preceding command.' }
}

$db = 'upgrade_' + [guid]::NewGuid().ToString('N')
$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
Invoke-LocalDb @('createdb','-w','-U','supabase_admin','-T','template0',$db)
Invoke-LocalDb @('pg_restore','-w','-U','supabase_admin','--single-transaction','--no-owner','--no-acl','-d',$db,'/tmp/reflink.dump')
$queryArgs = @('psql','-X','-w','-U','supabase_admin','-d',$db,'-v','ON_ERROR_STOP=1')
$countSql = 'select (select count(*) from public.facilities),(select count(*) from auth.users),(select count(*) from public.referrals),(select count(*) from storage.objects)'
$before = Invoke-LocalDb ($queryArgs + @('-At','-c',$countSql))
$migrations = Get-ChildItem (Join-Path $root 'supabase/migrations/*.sql') | Sort-Object Name
foreach ($migration in $migrations) {
    $file = $migration.FullName
    if ($migration.Name -eq '20261127184000_accept_standard_offline_referral_uuid.sql') {
        $file = Join-Path $PSScriptRoot 'offline_referral_key.sql'
    }
    Write-Output ('Testing ' + $migration.Name)
    docker --context $context cp $file "${container}:/tmp/reflink-upgrade.sql"
    if ($LASTEXITCODE -ne 0) { throw 'Could not copy migration.' }
    Invoke-LocalDb ($queryArgs + @('-f','/tmp/reflink-upgrade.sql'))
}
$after = Invoke-LocalDb ($queryArgs + @('-At','-c',$countSql))
if ($before -ne $after -or $after -ne '65|9|18|2') { throw 'Record counts differ from the December 4 recovery baseline.' }
Write-Output "Clinical migration rehearsal passed: $after"
