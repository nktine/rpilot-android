<?php
declare(strict_types=1);

/**
 * API mobile RPilot — fonctions communes.
 * Authentification par jeton porteur (aucun cookie, donc pas de CSRF).
 */

const MOBILE_TOKEN_DAYS   = 60;   // durée glissante d'un jeton d'appareil
const MOBILE_PENDING_MIN  = 10;   // validité d'une étape de connexion (choix compte / 2FA)
const MOBILE_SOON_DAYS    = 60;   // « à prévoir » si l'échéance tombe dans ce délai
const MOBILE_MAX_UPLOAD   = 12 * 1024 * 1024;

$ROOT = dirname(__DIR__, 2);
require_once $ROOT . '/bd.php';
if (is_file($ROOT . '/includes/controles_periodicite.php')) require_once $ROOT . '/includes/controles_periodicite.php';
if (is_file($ROOT . '/core/security/totp.php')) require_once $ROOT . '/core/security/totp.php';

/* ---------------------------------------------------------------- Réponses */

function m_cors(): void {
    $origin = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
    if (preg_match('#^(https?|capacitor)://localhost(:\d+)?$#', $origin)) {
        header('Access-Control-Allow-Origin: ' . $origin);
        header('Vary: Origin');
        header('Access-Control-Allow-Headers: Authorization, X-Mobile-Token, Content-Type');
        header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
        header('Access-Control-Max-Age: 86400');
    }
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') { http_response_code(204); exit; }
}

function m_json(array $data, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function m_error(string $message, int $status = 400, string $code = 'error'): never {
    m_json(['ok' => false, 'error' => $message, 'code' => $code], $status);
}

function m_input(): array {
    static $in = null;
    if ($in !== null) return $in;
    $raw = file_get_contents('php://input') ?: '';
    $in = [];
    if ($raw !== '') {
        $d = json_decode($raw, true);
        if (is_array($d)) $in = $d;
    }
    if (!$in && $_POST) $in = $_POST;
    return $in;
}

function m_require_post(): void {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') m_error('Méthode non autorisée.', 405);
}

/* ---------------------------------------------------------------- Schéma */

function m_schema(PDO $pdo): void {
    static $done = false;
    if ($done) return;
    $done = true;
    $pdo->exec("CREATE TABLE IF NOT EXISTS mobile_tokens (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id INT UNSIGNED NOT NULL,
        token_hash CHAR(64) NOT NULL,
        device VARCHAR(120) DEFAULT NULL,
        twofa_at DATETIME DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_used_at DATETIME DEFAULT NULL,
        expires_at DATETIME NOT NULL,
        revoked TINYINT(1) NOT NULL DEFAULT 0,
        UNIQUE KEY uq_token (token_hash),
        KEY idx_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS mobile_pending (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        pending_hash CHAR(64) NOT NULL,
        kind VARCHAR(10) NOT NULL,
        user_ids VARCHAR(255) NOT NULL,
        code_hash VARCHAR(255) DEFAULT NULL,
        attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
        device VARCHAR(120) DEFAULT NULL,
        expires_at DATETIME NOT NULL,
        UNIQUE KEY uq_pending (pending_hash)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS mobile_sso (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        code_hash CHAR(64) NOT NULL,
        token_id INT UNSIGNED NOT NULL,
        path VARCHAR(500) NOT NULL,
        expires_at DATETIME NOT NULL,
        used TINYINT(1) NOT NULL DEFAULT 0,
        UNIQUE KEY uq_code (code_hash)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS mobile_login_attempts (
        ip VARCHAR(64) NOT NULL PRIMARY KEY,
        attempts INT UNSIGNED NOT NULL DEFAULT 0,
        last_at DATETIME NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    // Ménage léger
    if (random_int(1, 50) === 1) {
        $pdo->exec("DELETE FROM mobile_pending WHERE expires_at < NOW()");
        $pdo->exec("DELETE FROM mobile_sso WHERE expires_at < NOW() - INTERVAL 1 DAY");
        $pdo->exec("DELETE FROM mobile_tokens WHERE expires_at < NOW() - INTERVAL 30 DAY");
    }
}

/* ---------------------------------------------------------------- Limitation des essais */

function m_ip(): string { return substr((string)($_SERVER['REMOTE_ADDR'] ?? '0'), 0, 64); }

function m_rate_check(PDO $pdo): void {
    $s = $pdo->prepare("SELECT attempts, last_at FROM mobile_login_attempts WHERE ip=?");
    $s->execute([m_ip()]);
    $r = $s->fetch(PDO::FETCH_ASSOC);
    if ($r && (int)$r['attempts'] >= 8 && strtotime((string)$r['last_at']) > time() - 900) {
        m_error('Trop de tentatives. Réessayez dans 15 minutes.', 429, 'rate_limited');
    }
}
function m_rate_fail(PDO $pdo): void {
    $pdo->prepare("INSERT INTO mobile_login_attempts (ip, attempts, last_at) VALUES (?,1,NOW())
        ON DUPLICATE KEY UPDATE attempts = IF(last_at < NOW() - INTERVAL 15 MINUTE, 1, attempts + 1), last_at = NOW()")
        ->execute([m_ip()]);
}
function m_rate_reset(PDO $pdo): void {
    $pdo->prepare("DELETE FROM mobile_login_attempts WHERE ip=?")->execute([m_ip()]);
}

/* ---------------------------------------------------------------- Utilisateurs */

function m_user(PDO $pdo, int $id): ?array {
    $s = $pdo->prepare("SELECT * FROM users WHERE id=? LIMIT 1");
    $s->execute([$id]);
    return $s->fetch(PDO::FETCH_ASSOC) ?: null;
}

/** Même porte que login.php : compte actif, adhésion valide, parrain actif. Renvoie un message d'erreur ou null. */
function m_gate(PDO $pdo, array $u): ?string {
    $role = (string)($u['role'] ?? '');
    if (($u['statut'] ?? 'inactif') !== 'actif') return "Ce compte n'est pas actif. Contactez votre administrateur.";
    foreach (['membership_expires_at', 'expires_at'] as $f) {
        if (!empty($u[$f]) && strtotime((string)$u[$f]) < time() && $role !== 'superadmin') {
            return "Votre adhésion a expiré. Renouvelez-la depuis le site pour réactiver l'application.";
        }
    }
    $pid = (int)($u['parent_id'] ?? 0);
    if ($pid > 0 && $pid !== (int)$u['id']) {
        $p = m_user($pdo, $pid);
        if ($p && (($p['statut'] ?? '') !== 'actif' || (!empty($p['membership_expires_at']) && strtotime((string)$p['membership_expires_at']) < time()))) {
            return "L'accès est indisponible : le compte parrain associé n'est plus actif.";
        }
    }
    return null;
}

function m_user_label(array $u): string {
    $n = trim(((string)($u['prenom'] ?? '')) . ' ' . ((string)($u['nom'] ?? '')));
    return $n !== '' ? $n : (string)($u['email'] ?? 'Compte');
}

function m_user_public(array $u): array {
    return [
        'id'      => (int)$u['id'],
        'email'   => (string)$u['email'],
        'prenom'  => (string)($u['prenom'] ?? ''),
        'nom'     => (string)($u['nom'] ?? ''),
        'name'    => m_user_label($u),
        'societe' => (string)($u['societe'] ?? ''),
        'role'    => (string)($u['role'] ?? 'utilisateur'),
        'profil'  => (string)($u['portail_profil'] ?? ''),
        'avatar'  => !empty($u['avatar']) ? (string)$u['avatar'] : null,
        'can_edit'=> m_can_edit($u),
    ];
}

function m_can_edit(array $u): bool {
    $p = (string)($u['portail_profil'] ?? '');
    return $p === '' || $p === 'collaborateur';
}

/* ---------------------------------------------------------------- Jetons */

function m_issue_token(PDO $pdo, int $userId, string $device, ?string $twofaAt): string {
    $token = bin2hex(random_bytes(32));
    $pdo->prepare("INSERT INTO mobile_tokens (user_id, token_hash, device, twofa_at, created_at, last_used_at, expires_at)
        VALUES (?,?,?,?,NOW(),NOW(), NOW() + INTERVAL " . MOBILE_TOKEN_DAYS . " DAY)")
        ->execute([$userId, hash('sha256', $token), mb_substr($device, 0, 120), $twofaAt]);
    return $token;
}

function m_bearer(): string {
    $h = (string)($_SERVER['HTTP_X_MOBILE_TOKEN'] ?? '');
    if ($h === '') {
        $a = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
        if (stripos($a, 'Bearer ') === 0) $h = trim(substr($a, 7));
    }
    return preg_match('/^[a-f0-9]{64}$/', $h) ? $h : '';
}

/** Authentifie la requête. Renvoie [user, tokenRow]. */
function m_auth(PDO $pdo): array {
    $t = m_bearer();
    if ($t === '') m_error('Session expirée. Reconnectez-vous.', 401, 'auth');
    $s = $pdo->prepare("SELECT * FROM mobile_tokens WHERE token_hash=? AND revoked=0 AND expires_at > NOW() LIMIT 1");
    $s->execute([hash('sha256', $t)]);
    $tok = $s->fetch(PDO::FETCH_ASSOC);
    if (!$tok) m_error('Session expirée. Reconnectez-vous.', 401, 'auth');
    $u = m_user($pdo, (int)$tok['user_id']);
    if (!$u) m_error('Compte introuvable.', 401, 'auth');
    $gate = m_gate($pdo, $u);
    if ($gate !== null) m_error($gate, 403, 'gate');
    if (empty($tok['last_used_at']) || strtotime((string)$tok['last_used_at']) < time() - 3600) {
        $pdo->prepare("UPDATE mobile_tokens SET last_used_at=NOW(), expires_at = NOW() + INTERVAL " . MOBILE_TOKEN_DAYS . " DAY WHERE id=?")
            ->execute([(int)$tok['id']]);
    }
    return [$u, $tok];
}

/* ---------------------------------------------------------------- Périmètre d'accès */

/** Identifiants des propriétaires de bâtiments visibles (soi, parrain, filleuls) — même règle que controles_obligatoires.php. */
function m_owner_ids(PDO $pdo, array $u): array {
    $uid = (int)$u['id'];
    $ids = [$uid];
    $pid = (int)($u['parent_id'] ?? 0);
    if ($pid > 0) $ids[] = $pid;
    $s = $pdo->prepare("SELECT id FROM users WHERE parent_id=?");
    $s->execute([$uid]);
    foreach ($s->fetchAll(PDO::FETCH_COLUMN) as $c) $ids[] = (int)$c;
    return array_values(array_unique(array_filter($ids)));
}

/** Liste des bâtiments accessibles (id => ligne). */
function m_buildings(PDO $pdo, array $u): array {
    static $cache = [];
    $key = (int)$u['id'];
    if (isset($cache[$key])) return $cache[$key];
    if (($u['portail_profil'] ?? '') !== '') {
        $s = $pdo->prepare("SELECT DISTINCT b.* FROM batiments b JOIN portail_acces a ON a.batiment_id=b.id
            WHERE a.user_id=? AND a.module='controles' ORDER BY b.nom");
        $s->execute([$key]);
    } else {
        $ids = m_owner_ids($pdo, $u);
        $ph = implode(',', array_fill(0, count($ids), '?'));
        $s = $pdo->prepare("SELECT b.* FROM batiments b WHERE b.user_id IN ($ph) ORDER BY b.nom");
        $s->execute($ids);
    }
    $out = [];
    foreach ($s->fetchAll(PDO::FETCH_ASSOC) as $b) $out[(int)$b['id']] = $b;
    return $cache[$key] = $out;
}

/* ---------------------------------------------------------------- Contrôles */

function m_norm(string $s): string {
    $s = mb_strtolower(trim($s), 'UTF-8');
    $s = strtr($s, ['é'=>'e','è'=>'e','ê'=>'e','ë'=>'e','à'=>'a','â'=>'a','ä'=>'a','î'=>'i','ï'=>'i','ô'=>'o','ö'=>'o','ù'=>'u','û'=>'u','ü'=>'u','ç'=>'c']);
    return preg_replace('/\s+/', ' ', $s) ?? $s;
}

function m_no_due(array $row): bool {
    if (function_exists('controle_sans_echeance')) return controle_sans_echeance($row);
    foreach (['installations_visees','reference_reglementaire','type_document','regl_installation','regl_label','regl_type_documents','regl_section'] as $f) {
        if (stripos((string)($row[$f] ?? ''), 'amiante') !== false) return true;
    }
    return false;
}

/**
 * Rapports « en vigueur » : le plus récent par bâtiment / établissement / type / installation / équipement.
 * Un nouveau rapport prend le dessus sur l'ancien (règle métier du registre).
 */
function m_current_reports(PDO $pdo, array $u, ?int $onlyBuilding = null): array {
    $buildings = m_buildings($pdo, $u);
    if (!$buildings) return [];
    $ids = array_keys($buildings);
    if ($onlyBuilding !== null) {
        if (!isset($buildings[$onlyBuilding])) return [];
        $ids = [$onlyBuilding];
    }
    $ph = implode(',', array_fill(0, count($ids), '?'));
    $s = $pdo->prepare("SELECT cr.*,
            r.installation_visees AS regl_installation, r.controle_reglementaire AS regl_label,
            r.type_documents AS regl_type_documents, r.section AS regl_section, r.periodicite_mois AS regl_periodicite_mois,
            be.nom AS etab_nom
        FROM controles_reglementaires cr
        LEFT JOIN controles_regl r ON r.id = cr.regl_id
        LEFT JOIN batiment_etablissements be ON be.id = cr.etablissement_id
        WHERE cr.batiment_id IN ($ph)");
    $s->execute($ids);

    $groups = [];
    foreach ($s->fetchAll(PDO::FETCH_ASSOC) as $r) {
        $equip = m_norm((string)($r['equipement_reference'] ?? ''));
        $regl = (int)($r['regl_id'] ?? 0);
        $type = $regl > 0
            ? 'regl:' . $regl
            : 'libre:' . m_norm((string)($r['installations_visees'] ?? '')) . '|' . m_norm((string)($r['reference_reglementaire'] ?? ''));
        $k = (int)$r['batiment_id'] . '|' . (int)($r['etablissement_id'] ?? 0) . '|' . $type . '|' . $equip;
        $groups[$k][] = $r;
    }

    $today = new DateTimeImmutable('today');
    $out = [];
    foreach ($groups as $group) {
        usort($group, static function (array $a, array $b): int {
            $c = strcmp((string)($b['date_enregistrement'] ?? ''), (string)($a['date_enregistrement'] ?? ''));
            return $c !== 0 ? $c : (int)$b['id'] <=> (int)$a['id'];
        });
        $r = $group[0];
        $out[] = m_report_view($r, $buildings[(int)$r['batiment_id']] ?? [], $today, count($group) - 1);
    }
    m_live_reserves($pdo, $out);
    usort($out, static fn($a, $b) => [$a['rank'], $a['days'] ?? 99999] <=> [$b['rank'], $b['days'] ?? 99999]);
    return $out;
}

/** Remplace les compteurs stockés par un décompte réel des réserves (hors abandonnées). */
function m_live_reserves(PDO $pdo, array &$reports): void {
    $ids = array_column($reports, 'id');
    if (!$ids) return;
    $ph = implode(',', array_fill(0, count($ids), '?'));
    $s = $pdo->prepare("SELECT control_id, statut, pourcentage_avancement, date_validation, date_echeance, priorite FROM controles_prescriptions WHERE control_id IN ($ph)");
    $s->execute($ids);
    $live = [];
    $today = date('Y-m-d');
    foreach ($s->fetchAll(PDO::FETCH_ASSOC) as $p) {
        if (m_reserve_abandoned($p)) continue;
        $c = &$live[(int)$p['control_id']];
        $c ??= ['total' => 0, 'open' => 0, 'high' => 0, 'overdue' => 0];
        $c['total']++;
        if (!m_reserve_closed($p)) {
            $c['open']++;
            if (in_array($p['priorite'], ['haute', 'critique'], true)) $c['high']++;
            if (!empty($p['date_echeance']) && $p['date_echeance'] < $today) $c['overdue']++;
        }
        unset($c);
    }
    foreach ($reports as &$r) {
        $l = $live[$r['id']] ?? ['total' => 0, 'open' => 0, 'high' => 0, 'overdue' => 0];
        $r['reserves'] = array_merge($r['reserves'], $l, [
            'closed' => $l['total'] - $l['open'],
            'progress' => $l['total'] ? (int)round(100 * ($l['total'] - $l['open']) / $l['total']) : 100,
        ]);
    }
    unset($r);
}

function m_report_view(array $r, array $bat, DateTimeImmutable $today, int $superseded = 0): array {
    $months = (int)($r['periodicite'] ?? 0);
    if ($months <= 0 && !empty($r['regl_periodicite_mois'])) $months = (int)$r['regl_periodicite_mois'];
    $noDue = m_no_due($r) || $months <= 0;
    $due = null; $days = null;
    if (!$noDue && !empty($r['date_controle'])) {
        try {
            $d = (new DateTimeImmutable((string)$r['date_controle']))->modify("+{$months} months");
            $due = $d->format('Y-m-d');
            $days = (int)$today->diff($d)->format('%r%a');
        } catch (Throwable $e) {}
    }
    $status = $noDue ? 'none' : ($days === null ? 'none' : ($days < 0 ? 'late' : ($days <= MOBILE_SOON_DAYS ? 'soon' : 'ok')));
    $rank = ['late' => 0, 'soon' => 1, 'ok' => 2, 'none' => 3][$status];

    $title = trim((string)($r['regl_installation'] ?? '')) ?: trim((string)($r['installations_visees'] ?? ''));
    $subtitle = trim((string)($r['regl_label'] ?? '')) ?: trim((string)($r['reference_reglementaire'] ?? ''));
    if ($title === '') $title = trim((string)($r['type_controle'] ?? '')) ?: 'Contrôle réglementaire';

    return [
        'id'          => (int)$r['id'],
        'building_id' => (int)$r['batiment_id'],
        'building'    => (string)($bat['nom'] ?? ''),
        'etab'        => $r['etab_nom'] !== null ? (string)$r['etab_nom'] : null,
        'title'       => $title,
        'subtitle'    => $subtitle,
        'equipment'   => (string)($r['equipement_reference'] ?? ''),
        'organisme'   => (string)($r['organisme'] ?? ''),
        'report_no'   => (string)($r['numero_rapport'] ?? ''),
        'date'        => (string)($r['date_controle'] ?? ''),
        'months'      => $noDue ? null : $months,
        'due'         => $due,
        'days'        => $days,
        'status'      => $status,
        'rank'        => $rank,
        'has_file'    => !empty($r['fichier_pdf']),
        'superseded'  => $superseded,
        'reserves'    => [
            'total'   => (int)($r['reserve_total'] ?? 0),
            'open'    => (int)($r['reserve_open_count'] ?? 0),
            'closed'  => (int)($r['reserve_closed_count'] ?? 0),
            'overdue' => (int)($r['reserve_overdue_count'] ?? 0),
            'progress'=> (int)($r['reserve_progress'] ?? 0),
            'none_declared' => (int)($r['reserve_declared_none'] ?? 0) === 1,
        ],
    ];
}

/** Vérifie qu'un rapport est accessible ; renvoie la ligne brute. */
function m_report_access(PDO $pdo, array $u, int $reportId): array {
    $s = $pdo->prepare("SELECT cr.*, r.installation_visees AS regl_installation, r.controle_reglementaire AS regl_label,
            r.type_documents AS regl_type_documents, r.section AS regl_section, r.periodicite_mois AS regl_periodicite_mois,
            be.nom AS etab_nom
        FROM controles_reglementaires cr
        LEFT JOIN controles_regl r ON r.id = cr.regl_id
        LEFT JOIN batiment_etablissements be ON be.id = cr.etablissement_id
        WHERE cr.id=? LIMIT 1");
    $s->execute([$reportId]);
    $r = $s->fetch(PDO::FETCH_ASSOC);
    if (!$r || !isset(m_buildings($pdo, $u)[(int)$r['batiment_id']])) m_error('Rapport inaccessible.', 404);
    return $r;
}

/* ---------------------------------------------------------------- Réserves */

function m_reserve_closed(array $p): bool {
    return in_array((string)($p['statut'] ?? ''), ['levee', 'levée', 'cloturee', 'clôturée'], true)
        || (int)($p['pourcentage_avancement'] ?? 0) >= 100
        || !empty($p['date_validation']);
}
function m_reserve_abandoned(array $p): bool {
    return in_array((string)($p['statut'] ?? ''), ['abandonnee', 'abandonnée'], true);
}

function m_reserve_view(array $p): array {
    $closed = m_reserve_closed($p);
    $abandoned = m_reserve_abandoned($p);
    $overdue = !$closed && !$abandoned && !empty($p['date_echeance']) && $p['date_echeance'] < date('Y-m-d');
    $text = trim((string)($p['titre'] ?? '')) ?: trim((string)($p['commentaire'] ?? ''));
    return [
        'id'        => (int)$p['id'],
        'report_id' => (int)$p['control_id'],
        'numero'    => (string)($p['numero'] ?? ''),
        'title'     => mb_strimwidth(preg_replace('/\s+/', ' ', $text) ?? $text, 0, 260, '…'),
        'text'      => (string)($p['commentaire'] ?? ''),
        'actions'   => (string)($p['actions_a_mener'] ?? ''),
        'priority'  => (string)($p['priorite'] ?? 'normale'),
        'status'    => (string)($p['statut'] ?? 'nouvelle'),
        'progress'  => $closed ? 100 : (int)($p['pourcentage_avancement'] ?? 0),
        'closed'    => $closed,
        'abandoned' => $abandoned,
        'overdue'   => $overdue,
        'due'       => $p['date_echeance'] ?: null,
        'assignee'  => (string)($p['assignee_nom'] ?? ''),
        'done_at'   => $p['date_realisation'] ?: null,
        'recurrent' => in_array((string)($p['recurrence_status'] ?? ''), ['recurrente', 'récurrente', 'reprise'], true) || (int)($p['recurrence_count'] ?? 1) > 1,
        'page'      => (string)($p['page_source'] ?? ''),
    ];
}

function m_reserve_access(PDO $pdo, array $u, int $reserveId): array {
    $s = $pdo->prepare("SELECT * FROM controles_prescriptions WHERE id=? LIMIT 1");
    $s->execute([$reserveId]);
    $p = $s->fetch(PDO::FETCH_ASSOC);
    if (!$p) m_error('Réserve introuvable.', 404);
    m_report_access($pdo, $u, (int)$p['control_id']);
    return $p;
}

/** Recalcule les compteurs du rapport (identique à portailSyncControl). */
function m_sync_control(PDO $pdo, int $id): void {
    $closed = "(statut IN ('levee','levée','cloturee','clôturée') OR COALESCE(pourcentage_avancement,0)>=100 OR date_validation IS NOT NULL)";
    $abandoned = "statut IN ('abandonnee','abandonnée')";
    $s = $pdo->prepare("SELECT COUNT(*) total, COALESCE(SUM($closed),0) closed_count,
        COALESCE(SUM(NOT ($closed) AND NOT ($abandoned)),0) open_count,
        COALESCE(SUM(NOT ($closed) AND NOT ($abandoned) AND date_echeance<CURDATE()),0) overdue_count,
        COALESCE(ROUND(AVG(CASE WHEN $closed THEN 100 ELSE COALESCE(pourcentage_avancement,0) END)),0) progress
        FROM controles_prescriptions WHERE control_id=?");
    $s->execute([$id]);
    $st = $s->fetch(PDO::FETCH_ASSOC);
    $pdo->prepare('UPDATE controles_reglementaires SET reserve_total=?, reserve_closed_count=?, reserve_open_count=?, reserve_overdue_count=?, reserve_progress=?, pourcentage_leve_reserve=? WHERE id=?')
        ->execute([$st['total'], $st['closed_count'], $st['open_count'], $st['overdue_count'], $st['progress'],
            $st['total'] ? (int)round(100 * $st['closed_count'] / $st['total']) : 0, $id]);
}

/** Enregistre une photo / un justificatif envoyé en base64. */
function m_store_proof(string $b64, string $name, int $controlId): array {
    if (preg_match('/^data:[^;]+;base64,/', $b64)) $b64 = substr($b64, strpos($b64, ',') + 1);
    $bin = base64_decode($b64, true);
    if ($bin === false || $bin === '') throw new InvalidArgumentException('Justificatif illisible.');
    if (strlen($bin) > MOBILE_MAX_UPLOAD) throw new InvalidArgumentException('Le justificatif doit faire moins de 12 Mo.');
    $mime = (new finfo(FILEINFO_MIME_TYPE))->buffer($bin) ?: '';
    $ext = ['application/pdf' => 'pdf', 'image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'][$mime] ?? null;
    if (!$ext) throw new InvalidArgumentException('Justificatif non autorisé : photo (JPG, PNG) ou PDF attendu.');
    $dir = 'uploads/controles_reserves/' . date('Y/m');
    $abs = dirname(__DIR__, 2) . '/' . $dir;
    if (!is_dir($abs) && !mkdir($abs, 0775, true) && !is_dir($abs)) throw new RuntimeException('Impossible de créer le dossier des justificatifs.');
    $file = 'reserve_' . $controlId . '_' . bin2hex(random_bytes(12)) . '.' . $ext;
    if (file_put_contents($abs . '/' . $file, $bin) === false) throw new RuntimeException("Impossible d'enregistrer le justificatif.");
    $clean = preg_replace('/[^\pL\pN ._-]+/u', '', $name) ?: ('photo.' . $ext);
    return ['path' => $dir . '/' . $file, 'name' => mb_substr($clean, 0, 240), 'mime' => $mime, 'size' => strlen($bin)];
}

function m_attach_file(PDO $pdo, int $reserveId, int $uid, array $stored, string $desc): void {
    $pdo->prepare("INSERT INTO controles_prescription_fichiers (prescription_id, uploaded_by, fichier_path, fichier_nom, mime_type, taille, description, created_at)
        VALUES (?,?,?,?,?,?,?,NOW())")
        ->execute([$reserveId, $uid, $stored['path'], $stored['name'], $stored['mime'], $stored['size'], mb_substr($desc, 0, 255)]);
}

/** Chemin absolu sûr d'un fichier stocké (uploads/ ou storage/portail/). */
function m_safe_file(string $rel): ?string {
    if ($rel === '' || str_contains($rel, '://') || str_contains($rel, "\0")) return null;
    $root = dirname(__DIR__, 2);
    $abs = realpath($root . '/' . ltrim($rel, '/'));
    if (!$abs || !is_file($abs)) return null;
    foreach ([$root . '/uploads/', $root . '/storage/portail/'] as $ok) {
        if (str_starts_with($abs, $ok)) return $abs;
    }
    return null;
}

/** Chemin local sûr pour une redirection dans le site. */
function m_safe_path(string $p): string {
    $p = trim($p);
    if ($p === '' || parse_url($p, PHP_URL_SCHEME) || parse_url($p, PHP_URL_HOST) || str_contains($p, '\\') || preg_match('~^(javascript|data|vbscript):~i', $p)) {
        return 'menu_modules_regipilot.php';
    }
    return ltrim($p, '/');
}
