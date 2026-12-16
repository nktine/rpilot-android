import {
  createElement, House, ClipboardCheck, ListChecks, Building2, LayoutGrid, ChevronRight, ChevronLeft, Camera, ImagePlus,
  FileText, LogOut, ExternalLink, RefreshCw, Search, TriangleAlert, CircleCheck, CircleAlert, Clock, User, Layers, Flag,
  Check, X, WifiOff, Lock, Mail, Eye, EyeOff, ArrowRight, ShieldCheck, CalendarClock, Hourglass, MessageSquare, Globe,
  Wrench, Gauge, Siren, Building, Sparkles, Images, Bell
} from 'lucide';

const MAP = {
  home: House, controls: ClipboardCheck, reserves: ListChecks, buildings: Building2, more: LayoutGrid,
  chevron: ChevronRight, back: ChevronLeft, camera: Camera, imagePlus: ImagePlus, file: FileText, logout: LogOut,
  external: ExternalLink, refresh: RefreshCw, search: Search, alert: TriangleAlert, check: CircleCheck, alertCircle: CircleAlert,
  clock: Clock, user: User, layers: Layers, flag: Flag, ok: Check, x: X, offline: WifiOff, lock: Lock, mail: Mail,
  eye: Eye, eyeOff: EyeOff, arrow: ArrowRight, shield: ShieldCheck, calendar: CalendarClock, hourglass: Hourglass,
  message: MessageSquare, globe: Globe, wrench: Wrench, gauge: Gauge, siren: Siren, building: Building, sparkles: Sparkles,
  images: Images, bell: Bell
};

const cache = {};
export function ic(name, cls = '') {
  const key = name + '|' + cls;
  if (!cache[key]) {
    const el = createElement(MAP[name] || CircleAlert);
    if (cls) el.setAttribute('class', el.getAttribute('class') + ' ' + cls);
    cache[key] = el.outerHTML;
  }
  return cache[key];
}
