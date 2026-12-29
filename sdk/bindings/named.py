"""Decode the two studio bookmark schemas without executing any site code."""
import json
from urllib.parse import quote, unquote


def require(value):
    if not value:
        raise ValueError('Invalid named moment')


def compact(text, painting):
    # A pasted URL is only a fragment source. Never navigate or fetch it.
    key = text.split('#', 1)[-1]
    if not key.startswith('named1.'):
        return text
    require(len(key) < 16384)
    body = key[7:]
    raw = unquote(body, errors='strict')
    try:
        data = json.loads(raw)
    except RecursionError as exc:
        raise ValueError('Excessive nesting') from exc
    require(type(data) is dict and list(data) == ['version', 'painting', 'edition', 'sample', 'controls'])
    require(type(data['version']) is int and data['version'] == 1 and data['painting'] == painting)
    n, edition, controls = data['sample'], data['edition'], data['controls']
    require(type(controls) is dict and list(controls) == sorted(controls))
    require(type(n) is int and 0 <= n <= (3599 if painting == 'waymarks' else 648000))

    def get(name, limit=100, nullable=False):
        require(name in controls)
        value = controls[name]
        if nullable and value is None:
            return '-'
        require(type(value) is int and 0 <= value <= limit)
        return value

    if painting == 'waymarks':
        require(edition in ('28c747d7', '28c747d7-weather'))
        mask = sum(get('lamp-'+name, 1) << i for i, name in enumerate(('iv', 'iii', 'ii', 'i')))
        if edition == '28c747d7':
            require(len(controls) == 6)
            rain = get('rain', 3)
            version = 1
        else:
            require(len(controls) == 8)
            rain = sum(get(name, 1) << i for i, name in enumerate(('mist', 'shower', 'drops')))
            version = 2
        fields = [n, rain, get('walk', 3599, True), mask]
        edition = '28c747d7'
    else:
        require(painting == 'last-coal' and edition in ('fb8e974a', '61e539eb'))
        version = 1 if edition == 'fb8e974a' else 2
        require(len(controls) == (5 if version == 1 else 14))
        effects = ('drop', 'ember', 'glow')
        fields = [n, get('age', 10800, True), *(get(k) for k in effects), get('sparks')]
        if version == 2:
            fields.extend(get(log+'-'+k) for log in ('rear', 'right', 'front') for k in effects)

    # Reject duplicate keys, alternate escapes, extra whitespace and aliases.
    require(quote(json.dumps(data, separators=(',', ':')), safe="~()*!.'-_") == body)
    return f'#v{version}.{edition}.' + ','.join(map(str, fields))
