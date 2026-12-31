<?php
/* =====================================================================
   PTF CRM — Shared S3 storage helpers
   - No output, no request routing: safe to include from public endpoints.
   - Persistent attachments are sent from PHP upload tmp files directly to S3.
   - The PHP temporary upload is released by PHP after the request; no durable
     attachment copy is made on the web host.
   ===================================================================== */

if (!function_exists('ptf_storage_load_cfg')) {
    function ptf_storage_load_cfg() {
        $paths = [
            dirname(__DIR__, 2) . '/storage-config.php',
            dirname(__DIR__, 3) . '/storage-config.php',
            dirname(__DIR__) . '/storage-config.php',
        ];
        foreach ($paths as $p) {
            if (file_exists($p)) {
                $cfg = include $p;
                if (is_array($cfg)) return $cfg;
            }
        }
        return null;
    }

    function ptf_storage_normalize_cfg($cfg) {
        if (!is_array($cfg) || empty($cfg['endpoint']) || empty($cfg['bucket']) || empty($cfg['access_key']) || empty($cfg['secret_key']) || empty($cfg['region'])) return null;
        $cfg['endpoint'] = rtrim((string)$cfg['endpoint'], '/');
        if (!preg_match('#^https?://#i', $cfg['endpoint'])) $cfg['endpoint'] = 'https://' . $cfg['endpoint'];
        return $cfg;
    }

    function ptf_storage_safe_name($name) {
        $name = preg_replace('/[^\w\-\.\x{0600}-\x{06FF} ]/u', '_', (string)$name);
        $name = trim(str_replace(' ', '-', $name), '-_.');
        return $name !== '' ? $name : 'file';
    }

    function ptf_storage_safe_folder($folder) {
        $folder = preg_replace('/[^A-Za-z0-9_\-\/]/', '', (string)$folder);
        $folder = trim($folder, '/');
        return $folder !== '' ? $folder : 'general';
    }

    function ptf_storage_hmac($key, $data, $raw = true) { return hash_hmac('sha256', $data, $key, $raw); }

    /* Return the Host value used both by cURL and by the SigV4 canonical
       request. Default ports must not leak into the canonical Host header. */
    function ptf_storage_host_header($cfg) {
        $cfg = ptf_storage_normalize_cfg($cfg);
        if (!$cfg) return '';
        $host = parse_url($cfg['endpoint'], PHP_URL_HOST);
        if (!$host) return '';
        $port = parse_url($cfg['endpoint'], PHP_URL_PORT);
        $scheme = strtolower((string)(parse_url($cfg['endpoint'], PHP_URL_SCHEME) ?: 'https'));
        $defaultPort = ($scheme === 'https' && (int)$port === 443) || ($scheme === 'http' && (int)$port === 80);
        return $host . ($port && !$defaultPort ? ':' . $port : '');
    }

    function ptf_storage_signing_key($cfg, $date) {
        return ptf_storage_hmac(
            ptf_storage_hmac(
                ptf_storage_hmac(
                    ptf_storage_hmac('AWS4' . $cfg['secret_key'], $date),
                    $cfg['region']
                ),
                's3'
            ),
            'aws4_request'
        );
    }

    function ptf_storage_object_key($folder, $originalName) {
        return ptf_storage_safe_folder($folder) . '/' . date('Y-m') . '/' . uniqid('', true) . '-' . ptf_storage_safe_name($originalName);
    }

    /**
     * Streams a PHP upload temp file to S3 with AWS Signature V4.
     * @return array{ok:bool,key?:string,error?:string,http?:int}
     */
    function ptf_storage_put_uploaded_file($tmpPath, $key) {
        if (!is_file($tmpPath) || !is_readable($tmpPath)) return ['ok' => false, 'error' => 'فایل موقت آپلود در دسترس نیست'];
        if (!function_exists('curl_init')) return ['ok' => false, 'error' => 'افزونه cURL روی هاست فعال نیست'];
        $cfg = ptf_storage_normalize_cfg(ptf_storage_load_cfg());
        if (!$cfg) return ['ok' => false, 'error' => 'پیکربندی فضای ابری یافت نشد'];

        $size = filesize($tmpPath);
        $max = max(1, (int)($cfg['max_mb'] ?? 25)) * 1048576;
        if ($size === false || $size > $max) return ['ok' => false, 'error' => 'حجم فایل از سقف فضای ابری بیشتر است'];

        $hostHeader = ptf_storage_host_header($cfg);
        if ($hostHeader === '') return ['ok' => false, 'error' => 'endpoint فضای ابری نامعتبر است'];
        $now = gmdate('Ymd\THis\Z');
        $date = gmdate('Ymd');
        $scope = $date . '/' . $cfg['region'] . '/s3/aws4_request';
        $payloadHash = hash_file('sha256', $tmpPath);
        $uri = '/' . $cfg['bucket'] . '/' . str_replace('%2F', '/', rawurlencode($key));
        $headersCanonical = "host:$hostHeader\n" . "x-amz-content-sha256:$payloadHash\n" . "x-amz-date:$now\n";
        $signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
        $canonicalRequest = implode("\n", ['PUT', $uri, '', $headersCanonical, $signedHeaders, $payloadHash]);
        $stringToSign = implode("\n", ['AWS4-HMAC-SHA256', $now, $scope, hash('sha256', $canonicalRequest)]);
        $signature = ptf_storage_hmac(ptf_storage_signing_key($cfg, $date), $stringToSign, false);
        $auth = 'AWS4-HMAC-SHA256 Credential=' . $cfg['access_key'] . '/' . $scope . ', SignedHeaders=' . $signedHeaders . ', Signature=' . $signature;

        $fh = @fopen($tmpPath, 'rb');
        if (!$fh) return ['ok' => false, 'error' => 'باز کردن فایل موقت ناموفق بود'];
        $ch = curl_init($cfg['endpoint'] . $uri);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_UPLOAD => true,
            CURLOPT_INFILE => $fh,
            CURLOPT_INFILESIZE => (int)$size,
            CURLOPT_TIMEOUT => 120,
            CURLOPT_CONNECTTIMEOUT => 12,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_HTTPHEADER => [
                'Authorization: ' . $auth,
                'x-amz-content-sha256: ' . $payloadHash,
                'x-amz-date: ' . $now,
            ],
        ]);
        curl_exec($ch);
        $http = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        fclose($fh);
        if ($http < 200 || $http >= 300) return ['ok' => false, 'error' => 'آپلود فضای ابری ناموفق بود' . ($err ? ': ' . $err : ' (HTTP ' . $http . ')'), 'http' => $http];
        return ['ok' => true, 'key' => $key, 'http' => $http];
    }

    /**
     * Server-to-server S3 request used by backup jobs. It signs the actual
     * payload and never trusts a request Host header or a browser token.
     */
    function ptf_storage_s3_request($cfg, $method, $uri, $query = '', $body = '') {
        $cfg = ptf_storage_normalize_cfg($cfg);
        if (!$cfg || !function_exists('curl_init')) return ['ok' => false, 'error' => 'پیکربندی یا cURL فضای ابری در دسترس نیست'];
        $hostHeader = ptf_storage_host_header($cfg);
        if ($hostHeader === '') return ['ok' => false, 'error' => 'endpoint فضای ابری نامعتبر است'];
        $now = gmdate('Ymd\THis\Z');
        $date = gmdate('Ymd');
        $scope = $date . '/' . $cfg['region'] . '/s3/aws4_request';
        $payloadHash = hash('sha256', (string)$body);
        $headersCanonical = 'host:' . $hostHeader . "\n" . 'x-amz-content-sha256:' . $payloadHash . "\n" . 'x-amz-date:' . $now . "\n";
        $signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
        $canonicalRequest = implode("\n", [$method, $uri, $query, $headersCanonical, $signedHeaders, $payloadHash]);
        $stringToSign = implode("\n", ['AWS4-HMAC-SHA256', $now, $scope, hash('sha256', $canonicalRequest)]);
        $signature = ptf_storage_hmac(ptf_storage_signing_key($cfg, $date), $stringToSign, false);
        $auth = 'AWS4-HMAC-SHA256 Credential=' . $cfg['access_key'] . '/' . $scope . ', SignedHeaders=' . $signedHeaders . ', Signature=' . $signature;
        $url = $cfg['endpoint'] . $uri . ($query !== '' ? '?' . $query : '');
        $headers = ['Authorization: ' . $auth, 'x-amz-content-sha256: ' . $payloadHash, 'x-amz-date: ' . $now];
        if (strtoupper($method) === 'PUT') $headers[] = 'Content-Type: application/octet-stream';
        $ch = curl_init($url);
        $options = [CURLOPT_RETURNTRANSFER => true, CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_TIMEOUT => 120, CURLOPT_CONNECTTIMEOUT => 12, CURLOPT_HTTPHEADER => $headers,
            CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2];
        if (strtoupper($method) === 'PUT') $options[CURLOPT_POSTFIELDS] = (string)$body;
        curl_setopt_array($ch, $options);
        $responseBody = curl_exec($ch);
        $http = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        return ['ok' => $http >= 200 && $http < 300, 'code' => $http, 'body' => $responseBody, 'err' => $err];
    }

    function ptf_storage_object_uri($cfg, $key) {
        return '/' . $cfg['bucket'] . '/' . str_replace('%2F', '/', rawurlencode((string)$key));
    }

    function ptf_storage_put_string($body, $key) {
        $key = trim((string)$key, '/');
        if ($key === '' || strpos($key, '..') !== false || preg_match('/[\x00-\x1F\x7F]/', $key)) {
            return ['ok' => false, 'error' => 'کلید فضای ابری نامعتبر است'];
        }
        $cfg = ptf_storage_normalize_cfg(ptf_storage_load_cfg());
        if (!$cfg) return ['ok' => false, 'error' => 'پیکربندی فضای ابری یافت نشد'];
        $result = ptf_storage_s3_request($cfg, 'PUT', ptf_storage_object_uri($cfg, $key), '', (string)$body);
        if (empty($result['ok'])) $result['error'] = 'آپلود فضای ابری ناموفق بود' . (!empty($result['err']) ? ': ' . $result['err'] : ' (HTTP ' . (int)$result['code'] . ')');
        return $result;
    }

    function ptf_storage_delete_object($key) {
        $key = trim((string)$key, '/');
        if ($key === '' || strpos($key, '..') !== false || preg_match('/[\x00-\x1F\x7F]/', $key)) return ['ok' => false, 'error' => 'کلید فضای ابری نامعتبر است'];
        $cfg = ptf_storage_normalize_cfg(ptf_storage_load_cfg());
        if (!$cfg) return ['ok' => false, 'error' => 'پیکربندی فضای ابری یافت نشد'];
        return ptf_storage_s3_request($cfg, 'DELETE', ptf_storage_object_uri($cfg, $key));
    }

    /* Parse one S3 ListObjectsV2 response. All callers use this parser so a
       namespaced or malformed response cannot be treated as an empty bucket. */
    function ptf_storage_parse_list_page($body) {
        $body = (string)$body;
        $objects = [];
        $next = '';
        $truncated = false;
        $hasSimpleXml = function_exists('simplexml_load_string');
        $xml = $hasSimpleXml ? @simplexml_load_string($body, 'SimpleXMLElement', defined('LIBXML_NONET') ? LIBXML_NONET : 0) : false;
        if ($xml !== false) {
            /* local-name() also supports S3 responses with a default XML namespace. */
            if (strtolower($xml->getName()) !== 'listbucketresult') {
                return ['ok' => false, 'error' => 'پاسخ فهرست فضای ابری نامعتبر است', 'truncated' => true];
            }
            $contents = $xml->xpath('//*[local-name()="Contents"]') ?: [];
            foreach ($contents as $item) {
                $key = $item->xpath('./*[local-name()="Key"]');
                $modified = $item->xpath('./*[local-name()="LastModified"]');
                $size = $item->xpath('./*[local-name()="Size"]');
                if (empty($key) || trim((string)$key[0]) === '') {
                    return ['ok' => false, 'error' => 'پاسخ فهرست فضای ابری نامعتبر است', 'truncated' => true];
                }
                $objects[] = ['key' => (string)$key[0], 'lastModified' => (string)($modified[0] ?? ''), 'size' => (int)($size[0] ?? 0)];
            }
            $truncatedNodes = $xml->xpath('//*[local-name()="IsTruncated"]');
            if (count($truncatedNodes) !== 1) return ['ok' => false, 'error' => 'پاسخ فهرست فضای ابری نامعتبر است', 'truncated' => true];
            $truncatedValue = strtolower(trim((string)$truncatedNodes[0]));
            if ($truncatedValue !== 'true' && $truncatedValue !== 'false') {
                return ['ok' => false, 'error' => 'پاسخ فهرست فضای ابری نامعتبر است', 'truncated' => true];
            }
            $truncated = $truncatedValue === 'true';
            $nextNodes = $xml->xpath('//*[local-name()="NextContinuationToken"]');
            $next = $truncated && !empty($nextNodes) ? trim((string)$nextNodes[0]) : '';
        } else {
            if ($hasSimpleXml || !preg_match('#<(?:[A-Za-z_][\w.-]*:)?ListBucketResult\b#', $body) || !preg_match('#</(?:[A-Za-z_][\w.-]*:)?ListBucketResult\s*>#', $body)) {
                return ['ok' => false, 'error' => 'پاسخ فهرست فضای ابری نامعتبر است', 'truncated' => true];
            }
            /* Fallback for PHP installations without SimpleXML. Parse each
               Contents independently; field order is not significant in XML. */
            preg_match_all('#<(?:[A-Za-z_][\w.-]*:)?Contents\b[^>]*>(.*?)</(?:[A-Za-z_][\w.-]*:)?Contents>#s', $body, $blocks, PREG_SET_ORDER);
            foreach ($blocks as $block) {
                $xmlBody = $block[1];
                $field = function ($name) use ($xmlBody) {
                    if (!preg_match('#<(?:[A-Za-z_][\w.-]*:)?' . preg_quote($name, '#') . '\b[^>]*>(.*?)</(?:[A-Za-z_][\w.-]*:)?' . preg_quote($name, '#') . '>#s', $xmlBody, $match)) return '';
                    return html_entity_decode(trim($match[1]), ENT_QUOTES | ENT_XML1, 'UTF-8');
                };
                $key = $field('Key');
                if ($key === '') return ['ok' => false, 'error' => 'پاسخ فهرست فضای ابری نامعتبر است', 'truncated' => true];
                $objects[] = ['key' => $key, 'lastModified' => $field('LastModified'), 'size' => (int)$field('Size')];
            }
            if (!preg_match('#<(?:[A-Za-z_][\w.-]*:)?IsTruncated\b[^>]*>\s*(true|false)\s*</(?:[A-Za-z_][\w.-]*:)?IsTruncated>#i', $body, $truncatedMatch)) {
                return ['ok' => false, 'error' => 'پاسخ فهرست فضای ابری نامعتبر است', 'truncated' => true];
            }
            $truncated = strtolower($truncatedMatch[1]) === 'true';
            if ($truncated && preg_match('#<(?:[A-Za-z_][\w.-]*:)?NextContinuationToken\b[^>]*>(.*?)</(?:[A-Za-z_][\w.-]*:)?NextContinuationToken>#s', $body, $match)) $next = html_entity_decode(trim($match[1]), ENT_QUOTES | ENT_XML1, 'UTF-8');
        }
        /* Never prune from a partial or malformed listing. */
        if ($truncated && $next === '') return ['ok' => false, 'error' => 'فهرست فضای ابری ناقص است', 'truncated' => true, 'objects' => $objects];
        return ['ok' => true, 'objects' => $objects, 'truncated' => $truncated, 'nextToken' => $next];
    }

    function ptf_storage_list_objects($prefix = '') {
        $cfg = ptf_storage_normalize_cfg(ptf_storage_load_cfg());
        if (!$cfg) return ['ok' => false, 'error' => 'پیکربندی فضای ابری یافت نشد'];
        $objects = [];
        $token = '';
        $pages = 0;
        do {
            $params = ['list-type' => '2', 'max-keys' => '1000', 'prefix' => (string)$prefix];
            if ($token !== '') $params['continuation-token'] = $token;
            /* SigV4 requires canonical query parameters sorted by name. */
            ksort($params, SORT_STRING);
            $queryParts = [];
            foreach ($params as $name => $value) $queryParts[] = rawurlencode($name) . '=' . rawurlencode((string)$value);
            $query = implode('&', $queryParts);
            $result = ptf_storage_s3_request($cfg, 'GET', '/' . $cfg['bucket'], $query);
            if (empty($result['ok'])) return $result;
            $page = ptf_storage_parse_list_page($result['body']);
            if (empty($page['ok'])) return $page;
            $objects = array_merge($objects, $page['objects']);
            $token = (string)$page['nextToken'];
            $pages++;
        } while ($token !== '' && $pages < 30);
        if ($token !== '') return ['ok' => false, 'error' => 'فهرست فضای ابری کامل نشد', 'truncated' => true, 'objects' => $objects];
        return ['ok' => true, 'objects' => $objects, 'truncated' => false, 'pages' => $pages];
    }
}
