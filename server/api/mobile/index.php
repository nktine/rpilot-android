<?php
declare(strict_types=1);

/**
 * API mobile RPilot — point d'entrée unique : /api/mobile/?r=<route>
 */

require_once __DIR__ . '/lib.php';
m_cors();

/** @var PDO $pdo */
try {
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    m_schema($pdo);
} catch (Throwable $e) {
    error_log('[mobile api schema] ' . $e->getMessage());
    m_error('Service momentanément indisponible.', 503);
}

$route = preg_replace('/[^a-z0-9_\/]/', '', strtolower((string)($_GET['r'] ?? '')));

try {
    switch ($route) {
        case 'ping':
            m_json(['ok' => true, 'app' => 'RPilot', 'version' => 1, 'time' => date('c')]);

        case 'login':          r_login($pdo);
        case 'login/choose':   r_login_choose($pdo);
        case 'login/2fa':      r_login_2fa($pdo);
        case 'login/resend':   r_login_resend($pdo);
        case 'logout':         r_logout($pdo);
        case 'me':             r_me($pdo);
        case 'dashboard':      r_dashboard($pdo);
        case 'buildings':      r_buildings($pdo);
        case 'building':       r_building($pdo);
        case 'controls':       r_controls($pdo);
        case 'reports':        r_reports($pdo);
        case 'report':         r_report($pdo);
        case 'reserve':        r_reserve($pdo);
        case 'reserve/lift':   r_reserve_lift($pdo);
        case 'reserve/update': r_reserve_update($pdo);
        case 'file':           r_file($pdo);
        case 'sso':            r_sso($pdo);
        default:               m_error('Route inconnue.', 404);
    }
} catch (InvalidArgumentException $e) {
    m_error($e->getMessage(), 422);
} catch (Throwable $e) {
    error_log('[mobile api] ' . $route . ' : ' . $e->getMessage() . ' @' . basename($e->getFile()) . ':' . $e->getLine());
    m_error('Une erreur est survenue. Réessayez.', 500);
}

/* ======================================================================== Connexion */

function m_device(): string {
    return mb_substr(trim((string)(m_input()['device'] ?? 'Android')), 0, 120) ?: 'Android';
}

function m_pending_create(PDO $pdo, string $kind, array $userIds, ?string $codeHash = null): string {
    $p = bin2hex(random_bytes(24));
    $pdo->prepare("INSERT INTO mobile_pending (pending_hash, kind, user_ids, code_hash, device, expires_at)
        VALUES (?,?,?,?,?, NOW() + INTERVAL " . MOBILE_PENDING_MIN . " MINUTE)")
        ->execute([hash('sha256', $p), $kind, implode(',', array_map('intval', $userIds)), $codeHash, m_device()]);
    return $p;
}

function m_pending_get(PDO $pdo, string $kind): array {
    $p = (string)(m_input()['pending'] ?? '');
    if (!preg_match('/^[a-f0-9]{48}$/', $p)) m_error('Étape de connexion expirée. Recommencez.', 401, 'pending');
    $s = $pdo->prepare("SELECT * FROM mobile_pending WHERE pending_hash=? AND kind=? AND expires_at > NOW() LIMIT 1");
    $s->execute([hash('sha256', $p), $kind]);
    $row = $s->fetch(PDO::FETCH_ASSOC);
    if (!$row) m_error('Étape de connexion expirée. Recommencez.', 401, 'pending');
    return $row;
}

/** Après identification : contrôle d'accès, éventuelle 2FA, puis jeton. */
function m_continue_login(PDO $pdo, array $u): never {
    $gate = m_gate($pdo, $u);
    if ($gate !== null) m_error($gate, 403, 'gate');

    $twofa = (int)($u['twofa_enabled'] ?? 0) === 1 || (int)($u['force_2fa'] ?? 0) === 1;
    if ($twofa) {
        $method = strtolower((string)($u['twofa_method'] ?? 'totp'));
        if ($method !== 'email' && (string)($u['twofa_secret'] ?? '') !== '' && (int)($u['twofa_enabled'] ?? 0) === 1) {
            $pending = m_pending_create($pdo, '2fa', [(int)$u['id']]);
            m_json(['ok' => true, 'step' => '2fa', 'method' => 'totp', 'pending' => $pending]);
        }
        [$pending, $sent] = m_send_email_code($pdo, $u);
        m_json(['ok' => true, 'step' => '2fa', 'method' => 'email', 'pending' => $pending,
            'email' => m_mask_email((string)$u['email']), 'sent' => $sent]);
    }

    m_finish_login($pdo, $u, null);
}

function m_finish_login(PDO $pdo, array $u, ?string $twofaAt): never {
    m_rate_reset($pdo);
    $token = m_issue_token($pdo, (int)$u['id'], m_device(), $twofaAt);
    m_json(['ok' => true, 'step' => 'done', 'token' => $token, 'user' => m_user_public($u)]);
}

function m_mask_email(string $e): string {
    [$a, $d] = array_pad(explode('@', $e, 2), 2, '');
    return mb_substr($a, 0, 2) . str_repeat('•', max(2, mb_strlen($a) - 2)) . '@' . $d;
}

function m_send_email_code(PDO $pdo, array $u, ?int $replacePendingId = null): array {
    $code = (string)random_int(100000, 999999);
    $hash = password_hash($code, PASSWORD_DEFAULT);
    if ($replacePendingId) {
        $pdo->prepare("UPDATE mobile_pending SET code_hash=?, attempts=0, expires_at = NOW() + INTERVAL " . MOBILE_PENDING_MIN . " MINUTE WHERE id=?")
            ->execute([$hash, $replacePendingId]);
        $pending = null;
    } else {
        $pending = m_pending_create($pdo, '2fa', [(int)$u['id']], $hash);
    }
    $sent = m_mail_code((string)$u['email'], $code);
    return [$pending, $sent];
}

function m_mail_code(string $to, string $code): bool {
    $root = dirname(__DIR__, 2);
    foreach (['/mail/src/Exception.php', '/mail/src/PHPMailer.php', '/mail/src/SMTP.php'] as $f) {
        if (is_file($root . $f)) require_once $root . $f;
    }
    if (is_file($root . '/config.php')) @include_once $root . '/config.php';
    $subject = 'Votre code de connexion RPilot';
    $html = '<div style="font-family:Arial,sans-serif;background:#f4f8ff;padding:24px"><div style="max-width:520px;margin:0 auto;background:#fff;border-radius:18px;padding:22px;border:1px solid #e2e8f0">'
        . '<div style="font-weight:800;color:#082f5f;font-size:17px">Connexion à l’application RPilot</div>'
        . '<p style="color:#334155">Voici votre code de vérification :</p>'
        . '<div style="font-size:28px;font-weight:900;letter-spacing:6px;text-align:center;padding:14px;background:#f8fafc;border-radius:12px;color:#0f172a">' . $code . '</div>'
        . '<p style="color:#64748b;font-size:13px">Ce code expire dans 10 minutes. Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.</p>'
        . '</div></div>';
    if (class_exists('\\PHPMailer\\PHPMailer\\PHPMailer')) {
        try {
            $m = new \PHPMailer\PHPMailer\PHPMailer(true);
            $m->CharSet = 'UTF-8';
            if (defined('SMTP_HOST') && SMTP_HOST) {
                $m->isSMTP();
                $m->Host = SMTP_HOST;
                $m->SMTPAuth = true;
                $m->Username = defined('SMTP_USER') ? SMTP_USER : '';
                $m->Password = defined('SMTP_PASS') ? SMTP_PASS : '';
                $m->Port = defined('SMTP_PORT') ? (int)SMTP_PORT : 587;
                $m->SMTPSecure = defined('SMTP_SECURE') ? SMTP_SECURE : ((int)$m->Port === 465 ? 'ssl' : 'tls');
            }
            $m->setFrom(defined('MAIL_FROM') ? (string)MAIL_FROM : 'no-reply@prevention-360.fr', defined('MAIL_FROM_NAME') ? (string)MAIL_FROM_NAME : 'Prevention-360');
            $m->addAddress($to);
            $m->isHTML(true);
            $m->Subject = $subject;
            $m->Body = $html;
            $m->send();
            return true;
        } catch (Throwable $e) { /* repli mail() */ }
    }
    $h = "MIME-Version: 1.0\r\nContent-Type: text/html; charset=UTF-8\r\nFrom: Prevention-360 <no-reply@prevention-360.fr>\r\n";
    return @mail($to, $subject, $html, $h);
}

function r_login(PDO $pdo): never {
    m_require_post();
    m_rate_check($pdo);
    $in = m_input();
    $email = mb_strtolower(trim((string)($in['email'] ?? '')), 'UTF-8');
    $password = (string)($in['password'] ?? '');
    if ($email === '' || $password === '') m_error('Renseignez votre e-mail et votre mot de passe.', 422);

    $s = $pdo->prepare("SELECT * FROM users WHERE LOWER(email)=?");
    $s->execute([$email]);
    $valid = [];
    foreach ($s->fetchAll(PDO::FETCH_ASSOC) as $row) {
        if (!empty($row['password']) && password_verify($password, (string)$row['password'])) $valid[] = $row;
    }
    if (!$valid) { m_rate_fail($pdo); m_error('Identifiants incorrects.', 401, 'credentials'); }

    if (count($valid) > 1) {
        $pending = m_pending_create($pdo, 'choose', array_column($valid, 'id'));
        m_json(['ok' => true, 'step' => 'choose', 'pending' => $pending, 'accounts' => array_map(static fn($u) => [
            'id' => (int)$u['id'],
            'name' => m_user_label($u),
            'societe' => (string)($u['societe'] ?? ''),
            'role' => (string)($u['role'] ?? ''),
            'profil' => (string)($u['portail_profil'] ?? ''),
        ], $valid)]);
    }
    m_continue_login($pdo, $valid[0]);
}

function r_login_choose(PDO $pdo): never {
    m_require_post();
    $row = m_pending_get($pdo, 'choose');
    $uid = (int)(m_input()['user_id'] ?? 0);
    if (!in_array($uid, array_map('intval', explode(',', (string)$row['user_ids'])), true)) m_error('Compte invalide.', 403);
    $pdo->prepare("DELETE FROM mobile_pending WHERE id=?")->execute([(int)$row['id']]);
    $u = m_user($pdo, $uid);
    if (!$u) m_error('Compte invalide.', 403);
    m_continue_login($pdo, $u);
}

function r_login_2fa(PDO $pdo): never {
    m_require_post();
    $row = m_pending_get($pdo, '2fa');
    if ((int)$row['attempts'] >= 5) {
        $pdo->prepare("DELETE FROM mobile_pending WHERE id=?")->execute([(int)$row['id']]);
        m_error('Trop de codes erronés. Recommencez la connexion.', 429, 'pending');
    }
    $u = m_user($pdo, (int)$row['user_ids']);
    if (!$u) m_error('Compte invalide.', 403);
    $code = preg_replace('/\s+/', '', (string)(m_input()['code'] ?? '')) ?? '';
    $ok = false;
    if ($row['code_hash']) {
        $ok = preg_match('/^\d{6}$/', $code) === 1 && password_verify($code, (string)$row['code_hash']);
    } elseif (function_exists('totp_verify') && (string)($u['twofa_secret'] ?? '') !== '') {
        $ok = totp_verify((string)$u['twofa_secret'], $code, 1);
    }
    if (!$ok && function_exists('backup_codes_verify_and_consume') && strlen($code) >= 6) {
        $ok = backup_codes_verify_and_consume($pdo, (int)$u['id'], $code);
    }
    if (!$ok) {
        $pdo->prepare("UPDATE mobile_pending SET attempts = attempts + 1 WHERE id=?")->execute([(int)$row['id']]);
        m_error('Code incorrect.', 401, 'code');
    }
    $pdo->prepare("DELETE FROM mobile_pending WHERE id=?")->execute([(int)$row['id']]);
    try { $pdo->prepare("UPDATE users SET twofa_last_verified_at=NOW() WHERE id=?")->execute([(int)$u['id']]); } catch (Throwable $e) {}
    m_finish_login($pdo, $u, date('Y-m-d H:i:s'));
}

function r_login_resend(PDO $pdo): never {
    m_require_post();
    $row = m_pending_get($pdo, '2fa');
    if (!$row['code_hash']) m_error('Utilisez votre application d’authentification.', 422);
    $u = m_user($pdo, (int)$row['user_ids']);
    if (!$u) m_error('Compte invalide.', 403);
    [, $sent] = m_send_email_code($pdo, $u, (int)$row['id']);
    m_json(['ok' => true, 'sent' => $sent]);
}

function r_logout(PDO $pdo): never {
    $t = m_bearer();
    if ($t !== '') $pdo->prepare("UPDATE mobile_tokens SET revoked=1 WHERE token_hash=?")->execute([hash('sha256', $t)]);
    m_json(['ok' => true]);
}

function r_me(PDO $pdo): never {
    [$u] = m_auth($pdo);
    m_json(['ok' => true, 'user' => m_user_public($u)]);
}

/* ======================================================================== Données */

function m_count_status(array $reports): array {
    $c = ['late' => 0, 'soon' => 0, 'ok' => 0, 'none' => 0];
    foreach ($reports as $r) $c[$r['status']]++;
    $c['total'] = count($reports);
    $dated = $c['late'] + $c['soon'] + $c['ok'];
    $c['compliance'] = $dated ? (int)round(100 * ($c['soon'] + $c['ok']) / $dated) : null;
    return $c;
}

function m_reserve_stats(PDO $pdo, array $reports): array {
    $st = ['open' => 0, 'high' => 0, 'overdue' => 0, 'closed' => 0, 'total' => 0, 'reports_with_open' => 0];
    foreach ($reports as $r) {
        $x = $r['reserves'];
        $st['open'] += $x['open']; $st['high'] += $x['high']; $st['overdue'] += $x['overdue'];
        $st['closed'] += $x['closed']; $st['total'] += $x['total'];
        if ($x['open'] > 0) $st['reports_with_open']++;
    }
    return $st;
}

function r_dashboard(PDO $pdo): never {
    [$u] = m_auth($pdo);
    $reports = m_current_reports($pdo, $u);
    $urgent = array_values(array_filter($reports, static fn($r) => in_array($r['status'], ['late', 'soon'], true)));
    m_json([
        'ok' => true,
        'user' => m_user_public($u),
        'buildings' => count(m_buildings($pdo, $u)),
        'controls' => m_count_status($reports),
        'reserves' => m_reserve_stats($pdo, $reports),
        'urgent' => array_slice($urgent, 0, 8),
        'generated_at' => date('c'),
    ]);
}

function r_buildings(PDO $pdo): never {
    [$u] = m_auth($pdo);
    $reports = m_current_reports($pdo, $u);
    $by = [];
    foreach ($reports as $r) $by[$r['building_id']][] = $r;
    $out = [];
    foreach (m_buildings($pdo, $u) as $id => $b) {
        $list = $by[$id] ?? [];
        $c = m_count_status($list);
        $open = 0;
        foreach ($list as $r) $open += $r['reserves']['open'];
        $out[] = [
            'id' => $id,
            'name' => (string)$b['nom'],
            'type' => (string)($b['type_batiment'] ?: ((int)($b['est_erp'] ?? 0) ? 'ERP' : 'Autre')),
            'category' => (string)($b['categorie_erp'] ?? ''),
            'exploitation' => (string)($b['type_exploitation'] ?? ''),
            'activity' => (string)($b['activite_principale'] ?? ''),
            'controls' => $c,
            'open_reserves' => $open,
        ];
    }
    m_json(['ok' => true, 'buildings' => $out]);
}

function r_building(PDO $pdo): never {
    [$u] = m_auth($pdo);
    $id = (int)($_GET['id'] ?? 0);
    $all = m_buildings($pdo, $u);
    if (!isset($all[$id])) m_error('Bâtiment inaccessible.', 404);
    $b = $all[$id];
    $reports = m_current_reports($pdo, $u, $id);
    $etabs = [];
    try {
        $s = $pdo->prepare("SELECT id, nom, activite, categorie_erp, type_exploitation FROM batiment_etablissements WHERE batiment_id=? AND actif=1 ORDER BY nom");
        $s->execute([$id]);
        $etabs = $s->fetchAll(PDO::FETCH_ASSOC);
    } catch (Throwable $e) {}
    $facts = [];
    foreach ([
        'type_batiment' => 'Type', 'categorie_erp' => 'Catégorie', 'type_exploitation' => 'Type d’exploitation',
        'activite_principale' => 'Activité', 'effectif' => 'Effectif', 'nombre_niveaux' => 'Niveaux',
        'hauteur_batiment' => 'Hauteur', 'surface_batiment' => 'Surface', 'ssi' => 'SSI',
        'emplacement_pc_securite' => 'PC sécurité', 'acces_engins' => 'Accès engins',
    ] as $k => $label) {
        $v = trim((string)($b[$k] ?? ''));
        if ($v !== '' && $v !== '0') $facts[] = ['label' => $label, 'value' => mb_strimwidth($v, 0, 160, '…')];
    }
    m_json([
        'ok' => true,
        'building' => ['id' => $id, 'name' => (string)$b['nom'], 'facts' => $facts, 'etablissements' => $etabs],
        'controls' => m_count_status($reports),
        'reserves' => m_reserve_stats($pdo, $reports),
        'reports' => $reports,
    ]);
}

function r_controls(PDO $pdo): never {
    [$u] = m_auth($pdo);
    $b = isset($_GET['building']) && $_GET['building'] !== '' ? (int)$_GET['building'] : null;
    $reports = m_current_reports($pdo, $u, $b);
    m_json(['ok' => true, 'counts' => m_count_status($reports), 'reports' => $reports]);
}

/** Rapports en vigueur avec des réserves (vue « levée des réserves »). */
function r_reports(PDO $pdo): never {
    [$u] = m_auth($pdo);
    $b = isset($_GET['building']) && $_GET['building'] !== '' ? (int)$_GET['building'] : null;
    $reports = m_current_reports($pdo, $u, $b);
    $out = array_values(array_filter($reports, static fn($r) => $r['reserves']['total'] > 0));
    usort($out, static fn($a, $b) => [$b['reserves']['open'] > 0, $b['reserves']['high'], $b['reserves']['open']] <=> [$a['reserves']['open'] > 0, $a['reserves']['high'], $a['reserves']['open']]);
    m_json(['ok' => true, 'reports' => $out]);
}

function r_report(PDO $pdo): never {
    [$u] = m_auth($pdo);
    $raw = m_report_access($pdo, $u, (int)($_GET['id'] ?? 0));
    $bat = m_buildings($pdo, $u)[(int)$raw['batiment_id']] ?? [];
    $view = m_report_view($raw, $bat, new DateTimeImmutable('today'));
    $s = $pdo->prepare("SELECT * FROM controles_prescriptions WHERE control_id=? ORDER BY CAST(numero AS UNSIGNED), numero, id");
    $s->execute([(int)$raw['id']]);
    $res = array_map('m_reserve_view', $s->fetchAll(PDO::FETCH_ASSOC));
    usort($res, static fn($a, $b) => [$a['closed'] || $a['abandoned'], !in_array($a['priority'], ['haute', 'critique'], true)] <=> [$b['closed'] || $b['abandoned'], !in_array($b['priority'], ['haute', 'critique'], true)]);
    m_json(['ok' => true, 'report' => $view, 'reserves' => $res, 'can_edit' => m_can_edit($u)]);
}

function r_reserve(PDO $pdo): never {
    [$u] = m_auth($pdo);
    $p = m_reserve_access($pdo, $u, (int)($_GET['id'] ?? 0));
    $files = [];
    $s = $pdo->prepare("SELECT id, fichier_nom, mime_type, description, created_at FROM controles_prescription_fichiers WHERE prescription_id=? ORDER BY id DESC");
    $s->execute([(int)$p['id']]);
    foreach ($s->fetchAll(PDO::FETCH_ASSOC) as $f) {
        $files[] = ['id' => (int)$f['id'], 'name' => (string)$f['fichier_nom'], 'mime' => (string)$f['mime_type'], 'description' => (string)($f['description'] ?? ''), 'date' => (string)$f['created_at']];
    }
    $history = [];
    $s = $pdo->prepare("SELECT s.commentaire, s.nouveau_statut, s.nouveau_pourcentage, s.created_at, u.prenom, u.nom, u.email
        FROM controles_prescription_suivis s LEFT JOIN users u ON u.id=s.user_id WHERE s.prescription_id=? ORDER BY s.id DESC LIMIT 30");
    $s->execute([(int)$p['id']]);
    foreach ($s->fetchAll(PDO::FETCH_ASSOC) as $h) {
        $history[] = ['comment' => (string)($h['commentaire'] ?? ''), 'status' => (string)($h['nouveau_statut'] ?? ''),
            'progress' => $h['nouveau_pourcentage'] !== null ? (int)$h['nouveau_pourcentage'] : null,
            'date' => (string)$h['created_at'], 'by' => m_user_label($h)];
    }
    m_json(['ok' => true, 'reserve' => m_reserve_view($p), 'files' => $files, 'history' => $history, 'can_edit' => m_can_edit($u)]);
}

function m_require_edit(array $u): void {
    if (!m_can_edit($u)) m_error('Votre profil est en consultation seule.', 403, 'readonly');
}

function r_reserve_lift(PDO $pdo): never {
    m_require_post();
    [$u] = m_auth($pdo);
    m_require_edit($u);
    $in = m_input();
    $comment = trim((string)($in['comment'] ?? ''));
    if (mb_strlen($comment) > 4000) m_error('Commentaire trop long (4 000 caractères maximum).', 422);
    $pdo->beginTransaction();
    try {
        $s = $pdo->prepare("SELECT * FROM controles_prescriptions WHERE id=? FOR UPDATE");
        $s->execute([(int)($in['id'] ?? 0)]);
        $p = $s->fetch(PDO::FETCH_ASSOC);
        if (!$p) throw new InvalidArgumentException('Réserve introuvable.');
        m_report_access($pdo, $u, (int)$p['control_id']);
        if (m_reserve_closed($p) || m_reserve_abandoned($p)) throw new InvalidArgumentException('Cette réserve est déjà clôturée.');

        $photos = is_array($in['photos'] ?? null) ? array_slice($in['photos'], 0, 4) : [];
        $stored = [];
        foreach ($photos as $i => $ph) {
            if (!is_array($ph) || empty($ph['data'])) continue;
            $stored[] = m_store_proof((string)$ph['data'], (string)($ph['name'] ?? ('photo_' . ($i + 1) . '.jpg')), (int)$p['control_id']);
        }

        $pdo->prepare("UPDATE controles_prescriptions SET statut='levee', date_realisation=?, date_validation=?, validation_by=?, pourcentage_avancement=100,
            commentaire_validation = IF(? <> '', ?, commentaire_validation) WHERE id=?")
            ->execute([date('Y-m-d'), date('Y-m-d H:i:s'), (int)$u['id'], $comment, $comment, (int)$p['id']]);
        $pdo->prepare("INSERT INTO controles_prescription_suivis (prescription_id, user_id, commentaire, nouveau_statut, nouveau_pourcentage, created_at) VALUES (?,?,?,'levee',100,NOW())")
            ->execute([(int)$p['id'], (int)$u['id'], $comment !== '' ? $comment : 'Réserve levée depuis l’application mobile.']);
        foreach ($stored as $f) m_attach_file($pdo, (int)$p['id'], (int)$u['id'], $f, 'Justificatif de levée (application mobile)');
        m_sync_control($pdo, (int)$p['control_id']);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
    $s = $pdo->prepare("SELECT * FROM controles_prescriptions WHERE id=?");
    $s->execute([(int)$p['id']]);
    m_json(['ok' => true, 'reserve' => m_reserve_view($s->fetch(PDO::FETCH_ASSOC)), 'files_added' => count($stored)]);
}

/** Avancement, priorité ou commentaire (sans lever). */
function r_reserve_update(PDO $pdo): never {
    m_require_post();
    [$u] = m_auth($pdo);
    m_require_edit($u);
    $in = m_input();
    $p = m_reserve_access($pdo, $u, (int)($in['id'] ?? 0));
    if (m_reserve_closed($p) || m_reserve_abandoned($p)) m_error('Cette réserve est déjà clôturée.', 422);

    $sets = []; $params = [];
    $newStatus = null; $newPct = null;
    if (isset($in['priority'])) {
        $prio = (string)$in['priority'];
        if (!in_array($prio, ['basse', 'normale', 'haute', 'critique'], true)) m_error('Priorité invalide.', 422);
        $sets[] = 'priorite=?'; $params[] = $prio;
    }
    if (isset($in['progress'])) {
        $newPct = max(0, min(95, (int)$in['progress']));
        $sets[] = 'pourcentage_avancement=?'; $params[] = $newPct;
        if (in_array($p['statut'], ['nouvelle', 'a_traiter'], true) && $newPct > 0) { $newStatus = 'en_cours'; $sets[] = "statut='en_cours'"; }
    }
    $comment = trim((string)($in['comment'] ?? ''));
    if (mb_strlen($comment) > 4000) m_error('Commentaire trop long.', 422);
    $photos = is_array($in['photos'] ?? null) ? array_slice($in['photos'], 0, 4) : [];
    if (!$sets && $comment === '' && !$photos) m_error('Aucune modification.', 422);

    $pdo->beginTransaction();
    try {
        if ($sets) {
            $params[] = (int)$p['id'];
            $pdo->prepare('UPDATE controles_prescriptions SET ' . implode(', ', $sets) . ' WHERE id=?')->execute($params);
        }
        if ($comment !== '' || $newPct !== null || $photos) {
            $pdo->prepare("INSERT INTO controles_prescription_suivis (prescription_id, user_id, commentaire, nouveau_statut, nouveau_pourcentage, created_at) VALUES (?,?,?,?,?,NOW())")
                ->execute([(int)$p['id'], (int)$u['id'], $comment !== '' ? $comment : null, $newStatus, $newPct]);
        }
        foreach ($photos as $i => $ph) {
            if (!is_array($ph) || empty($ph['data'])) continue;
            m_attach_file($pdo, (int)$p['id'], (int)$u['id'], m_store_proof((string)$ph['data'], (string)($ph['name'] ?? ('photo_' . ($i + 1) . '.jpg')), (int)$p['control_id']), 'Photo de suivi (application mobile)');
        }
        m_sync_control($pdo, (int)$p['control_id']);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
    $s = $pdo->prepare("SELECT * FROM controles_prescriptions WHERE id=?");
    $s->execute([(int)$p['id']]);
    m_json(['ok' => true, 'reserve' => m_reserve_view($s->fetch(PDO::FETCH_ASSOC))]);
}

/** Téléchargement d'un rapport (?report=) ou d'un justificatif (?id=). */
function r_file(PDO $pdo): never {
    [$u] = m_auth($pdo);
    $path = null; $name = 'document';
    if (!empty($_GET['report'])) {
        $r = m_report_access($pdo, $u, (int)$_GET['report']);
        $path = m_safe_file((string)($r['fichier_pdf'] ?? ''));
        $name = 'Rapport ' . preg_replace('/[^\pL\pN _-]+/u', '', (string)($r['numero_rapport'] ?: $r['id']));
    } elseif (!empty($_GET['id'])) {
        $s = $pdo->prepare("SELECT * FROM controles_prescription_fichiers WHERE id=?");
        $s->execute([(int)$_GET['id']]);
        $f = $s->fetch(PDO::FETCH_ASSOC);
        if ($f) {
            m_reserve_access($pdo, $u, (int)$f['prescription_id']);
            $path = m_safe_file((string)$f['fichier_path']);
            $name = pathinfo((string)$f['fichier_nom'], PATHINFO_FILENAME) ?: 'justificatif';
        }
    }
    if (!$path) m_error('Document indisponible.', 404);
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($path) ?: 'application/octet-stream';
    $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
    while (ob_get_level()) ob_end_clean();
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . filesize($path));
    header('Content-Disposition: inline; filename="' . addslashes($name) . '.' . $ext . '"');
    header('Cache-Control: private, no-store');
    readfile($path);
    exit;
}

/** Lien à usage unique pour ouvrir le site déjà connecté. */
function r_sso(PDO $pdo): never {
    m_require_post();
    [, $tok] = m_auth($pdo);
    $path = m_safe_path((string)(m_input()['path'] ?? ''));
    $code = bin2hex(random_bytes(24));
    $pdo->prepare("INSERT INTO mobile_sso (code_hash, token_id, path, expires_at) VALUES (?,?,?, NOW() + INTERVAL 90 SECOND)")
        ->execute([hash('sha256', $code), (int)$tok['id'], mb_substr($path, 0, 500)]);
    $base = defined('BASE_URL') ? rtrim((string)BASE_URL, '/') : 'https://' . ($_SERVER['HTTP_HOST'] ?? 'registre.prevention-360.fr');
    m_json(['ok' => true, 'url' => $base . '/api/mobile/sso.php?c=' . $code]);
}
