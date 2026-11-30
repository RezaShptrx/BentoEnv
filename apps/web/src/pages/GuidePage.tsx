import {
  Activity,
  ArrowLeft,
  BookOpen,
  Bot,
  CheckCircle2,
  Database,
  GitFork,
  Layers,
  Moon,
  Search,
  Settings2,
  ShieldAlert,
  Sun,
  Table2,
  Terminal,
  Upload,
  Users,
} from 'lucide-react';
import { useMemo, useState, type ComponentType } from 'react';
import type { WorkspaceTab } from '../components/WorkspaceLayout.js';

interface GuidePageProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  isConnected: boolean;
  onBack: () => void;
  onJumpToTab?: (tab: WorkspaceTab) => void;
}

type FeatureCategoryId =
  | 'all'
  | 'data'
  | 'schema'
  | 'sql_ai'
  | 'db_ops'
  | 'objects_users'
  | 'server_tools';

interface FeatureCategory {
  id: Exclude<FeatureCategoryId, 'all'>;
  title: string;
  subtitle: string;
  icon: ComponentType<{ className?: string }>;
  targetTab?: WorkspaceTab;
  targetLabel?: string;
  items: { name: string; desc: string }[];
}

const FEATURE_CATEGORIES: FeatureCategory[] = [
  {
    id: 'data',
    title: 'Data Browser & Manipulasi Data',
    subtitle: 'Jelajahi, filter, ubah, dan lindungi data baris tanpa menulis SQL manual.',
    icon: Table2,
    targetTab: 'db_tables',
    targetLabel: 'Lihat Daftar Tabel',
    items: [
      {
        name: 'Inline Edit, Duplikat & Bulk Edit',
        desc: 'Klik dua kali sel untuk edit cepat, duplikat baris, atau centang banyak baris untuk edit/hapus massal.',
      },
      {
        name: 'Filter Lanjutan & Paginasi Fleksibel',
        desc: 'Mendukung filter =, !=, mengandung, >, >=, <, <=, BETWEEN, IN, IS NULL, IS NOT NULL, dan 10–100 baris/halaman.',
      },
      {
        name: 'Cari & Ganti Massal (Find & Replace)',
        desc: 'Pratinjau kecocokan lalu ganti teks serentak pada kolom tertentu.',
      },
      {
        name: 'Auto-Hash Password & Fungsi SQL',
        desc: 'Hash kolom sandi otomatis (bcrypt, SHA-256, MD5) serta fungsi NOW(), UUID(), UPPER(), LOWER(), TRIM().',
      },
      {
        name: 'Preview JSON, Long Text & BLOB/Gambar',
        desc: 'Rapikan JSON, baca teks panjang, serta lihat Hex dump dan pratinjau gambar (PNG/JPEG/GIF/WEBP).',
      },
      {
        name: 'Smart Dummy Seeder & Visibilitas Kolom',
        desc: 'Isi 5–50 data contoh realistis sesuai tipe kolom & relasi FK, serta sembunyikan kolom yang tidak diperlukan.',
      },
    ],
  },
  {
    id: 'schema',
    title: 'Struktur Tabel, Indeks & Designer ERD',
    subtitle: 'Kelola struktur kolom ala phpMyAdmin dan rancang relasi antar tabel secara visual.',
    icon: GitFork,
    targetTab: 'designer',
    targetLabel: 'Buka Designer ERD',
    items: [
      {
        name: 'Editor Kolom Lengkap & Drag-and-Drop',
        desc: 'Tambah atau ubah banyak kolom sekaligus lengkap dengan tipe, panjang, collation, atribut, dan geser urutan kolom.',
      },
      {
        name: 'Indeks Tunggal & Indeks Komposit',
        desc: 'Lihat seluruh indeks tabel dan buat indeks multi-kolom (INDEX, UNIQUE, PRIMARY, FULLTEXT).',
      },
      {
        name: 'Partisi, Salin & Truncate Tabel',
        desc: 'Duplikat tabel (struktur/data), kosongkan tabel (TRUNCATE), preview DDL, dan kelola partisi HASH/KEY (MySQL).',
      },
      {
        name: 'Designer ERD Visual + Export SVG/PNG',
        desc: 'Seret titik kolom untuk menghubungkan Foreign Key, sorot relasi tabel, dan unduh diagram ke SVG atau PNG.',
      },
      {
        name: 'Print View & Dokumentasi Skema',
        desc: 'Cetak struktur tabel ke PDF atau unduh sebagai dokumentasi Markdown (.md).',
      },
    ],
  },
  {
    id: 'sql_ai',
    title: 'SQL Workspace & Asisten AI Gemini',
    subtitle: 'Tulis query cepat dengan editor multi-tab, puzzle visual, atau bantuan AI.',
    icon: Terminal,
    targetTab: 'db_sql',
    targetLabel: 'Buka SQL Database',
    items: [
      {
        name: 'Multi-Tab Query, Format SQL & Explain',
        desc: 'Buka banyak tab SQL bersamaan, rapikan format query, dan cek rencana eksekusi (EXPLAIN / EXPLAIN QUERY PLAN).',
      },
      {
        name: 'Mode Puzzle SQL (Visual Builder)',
        desc: 'Susun query SELECT, JOIN, WHERE, GROUP BY secara visual dengan blok untuk pengguna pemula.',
      },
      {
        name: 'Saved Snippets, Grafik & Export Hasil',
        desc: 'Simpan query favorit, tampilkan hasil sebagai grafik (Bar/Line/Pie), dan ekspor hasil query ke CSV/JSON.',
      },
      {
        name: 'AI Agent Gemini dengan Persetujuan',
        desc: 'Tanyakan data dengan bahasa alami; aksi pembuatan/perubahan tabel selalu meminta persetujuan Anda lebih dulu.',
      },
    ],
  },
  {
    id: 'db_ops',
    title: 'Operasi, Impor & Backup Database',
    subtitle: 'Kelola siklus hidup database dan migrasi data dalam berbagai format.',
    icon: Settings2,
    targetTab: 'db_operations',
    targetLabel: 'Buka Operasi DB',
    items: [
      {
        name: 'Ubah Nama, Salin & Hapus Database',
        desc: 'Rename database, kloning struktur/data ke database baru, ubah collation, atau hapus database dengan konfirmasi Safe Guard.',
      },
      {
        name: 'Impor Database (.sql) & Tempel SQL',
        desc: 'Eksekusi dump phpMyAdmin/mysqldump/pg_dump (mendukung DELIMITER, dollar-quote, nonaktifkan FK sementara, Continue on Error).',
      },
      {
        name: 'Backup Kustom (.sql / .sql.gz)',
        desc: 'Pilih tabel tertentu, sertakan struktur/data, kompresi Gzip, dan ekspor tanpa batas 5.000 baris.',
      },
      {
        name: 'Format Export & Import Tabel Lengkap',
        desc: 'Ekspor tabel ke CSV, JSON, SQL, XML, YAML, PHP Array, dan Markdown; impor dari CSV, Excel (.xlsx), dan SQL.',
      },
      {
        name: 'Perawatan & Pengosongan Database',
        desc: 'Jalankan Analyze, Optimize, Check, atau Vacuum, serta Truncate seluruh tabel atau kosongkan database.',
      },
    ],
  },
  {
    id: 'objects_users',
    title: 'Objek Database, Pencarian & Hak Akses User',
    subtitle: 'Atur Views, Triggers, Routines, Events, pencarian global, dan keamanan akun.',
    icon: Layers,
    targetTab: 'db_objects',
    targetLabel: 'Buka Objek Database',
    items: [
      {
        name: 'Views, Triggers, Procedures & Events',
        desc: 'Buat, pratinjau SQL, dan hapus Views, Triggers, Stored Procedures/Functions, serta Events Scheduler (MySQL).',
      },
      {
        name: 'Pencarian Global Lintas Tabel',
        desc: 'Cari kata kunci atau ID di seluruh tabel dan kolom dalam satu database sekaligus.',
      },
      {
        name: 'Manajemen User Granular & Account Lock',
        desc: 'Buat/edit user, ganti password, kunci/buka akun (LOCK/NOLOGIN), dan atur hak akses per database atau per tabel.',
      },
    ],
  },
  {
    id: 'server_tools',
    title: 'Monitor Server, Variabel, Tracking & Schema Diff',
    subtitle: 'Pantau kesehatan server, audit perubahan, dan sinkronkan skema antar database.',
    icon: Activity,
    targetTab: 'db_tools',
    targetLabel: 'Buka Alat Server',
    items: [
      {
        name: 'Monitor Proses, Metrik & Storage Engines',
        desc: 'Lihat query aktif (Process List) dan hentikan query macet (Kill), plus statistik server, engines, dan charsets.',
      },
      {
        name: 'Variabel Server Runtime',
        desc: 'Cari dan ubah variabel konfigurasi server MySQL/PostgreSQL (atau cek PRAGMA SQLite).',
      },
      {
        name: 'Tracking Perubahan (Audit Log)',
        desc: 'Catat otomatis riwayat operasi DDL/DML per database dan tabel untuk kebutuhan audit.',
      },
      {
        name: 'Schema Diff & Migrasi Otomatis',
        desc: 'Bandingkan struktur dua database (misal dev vs staging), hasilkan SQL ALTER/CREATE, dan terapkan langsung.',
      },
    ],
  },
];

const ENGINE_MATRIX: { feature: string; mysql: string; postgres: string; sqlite: string }[] = [
  { feature: 'Tabel, Data Browser, Find & Replace, Seeder', mysql: 'Penuh', postgres: 'Penuh', sqlite: 'Penuh' },
  { feature: 'SQL Workspace, Mode Puzzle, Format & Explain', mysql: 'Penuh', postgres: 'Penuh', sqlite: 'Penuh' },
  { feature: 'Designer ERD & Export SVG/PNG', mysql: 'Penuh', postgres: 'Penuh', sqlite: 'Penuh' },
  { feature: 'Impor .sql & Backup Kustom (.sql / .sql.gz)', mysql: 'Penuh', postgres: 'Penuh', sqlite: 'Penuh' },
  { feature: 'Rename, Copy & Drop Database', mysql: 'Penuh', postgres: 'Penuh', sqlite: 'Single file (main)' },
  { feature: 'Views & Triggers', mysql: 'Penuh', postgres: 'Views + Drop Trigger', sqlite: 'Penuh' },
  { feature: 'Stored Procedures / Functions & Events', mysql: 'Penuh', postgres: 'Procedures/Functions', sqlite: 'Tidak tersedia' },
  { feature: 'User & Hak Akses Granular', mysql: 'Penuh', postgres: 'Penuh', sqlite: 'Tidak berlaku' },
  { feature: 'Partisi Tabel & Drag Urutan Kolom', mysql: 'Penuh', postgres: 'Baca DDL/Index', sqlite: 'Tidak berlaku' },
  { feature: 'Monitor Proses, Variabel & Schema Diff', mysql: 'Penuh', postgres: 'Penuh', sqlite: 'PRAGMA + Diff' },
];

export function GuidePage({
  theme,
  onToggleTheme,
  isConnected,
  onBack,
  onJumpToTab,
}: GuidePageProps) {
  const [selectedCategory, setSelectedCategory] = useState<FeatureCategoryId>('all');
  const [searchText, setSearchText] = useState('');

  const filteredCategories = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return FEATURE_CATEGORIES.filter(
      (cat) => selectedCategory === 'all' || cat.id === selectedCategory,
    )
      .map((cat) => {
        if (!q) return cat;
        const catMatches =
          cat.title.toLowerCase().includes(q) || cat.subtitle.toLowerCase().includes(q);
        const matchingItems = cat.items.filter(
          (item) =>
            item.name.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q),
        );
        if (catMatches) return cat;
        if (matchingItems.length > 0) return { ...cat, items: matchingItems };
        return null;
      })
      .filter((c): c is FeatureCategory => c !== null);
  }, [selectedCategory, searchText]);

  return (
    <div className="min-h-screen bg-[var(--color-background)] text-[var(--color-foreground)]">
      <header className="sticky top-0 z-20 border-b border-[var(--color-border)] bg-[var(--color-card)]/95 px-4 py-3 backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--color-accent)] text-[var(--color-on-accent)]">
              <BookOpen className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-bold sm:text-base">Panduan & Pengenalan Fitur SimpleDB</h1>
              <p className="text-[11px] text-[var(--color-muted-foreground)]">
                Panel database MySQL/MariaDB, PostgreSQL, dan SQLite yang ringkas, aman, dan lengkap
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3.5 text-xs font-semibold text-[var(--color-on-accent)] hover:brightness-110"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {isConnected ? 'Kembali ke Workspace' : 'Mulai Hubungkan Database'}
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Ganti tema terang atau gelap"
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-background)] hover:bg-[var(--color-muted)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-6">
        {/* Hero + Quick Start 3 Langkah */}
        <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-5 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl space-y-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#22C55E]/15 px-3 py-1 text-xs font-semibold text-[var(--color-accent)]">
                <Database className="h-3.5 w-3.5" />
                3 Engine dalam 1 Panel
              </span>
              <h2 className="text-xl font-bold sm:text-2xl">
                Kelola Database dengan Mudah, Aman, dan Modern
              </h2>
              <p className="text-xs leading-relaxed text-[var(--color-muted-foreground)] sm:text-sm">
                SimpleDB menggabungkan kelengkapan fitur manajemen ala phpMyAdmin dengan antarmuka modern, perlindungan <strong>Safe Guard</strong> untuk aksi berisiko, serta asisten AI Gemini.
              </p>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-3 lg:w-[460px] lg:grid-cols-1">
              {[
                {
                  step: '1',
                  title: 'Hubungkan Database',
                  desc: 'Simpan profil MySQL, PostgreSQL, atau coba instan pakai SQLite (:memory:).',
                },
                {
                  step: '2',
                  title: 'Pilih atau Impor Database',
                  desc: 'Buat database baru, kelola tabel visual, atau impor file .sql dump.',
                },
                {
                  step: '3',
                  title: 'Eksplorasi Data & SQL',
                  desc: 'Edit data langsung, desain ERD relasi, atau jalankan SQL dengan aman.',
                },
              ].map((s) => (
                <div
                  key={s.step}
                  className="flex items-start gap-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-3 text-xs"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent)] font-mono font-bold text-[var(--color-on-accent)]">
                    {s.step}
                  </span>
                  <div>
                    <p className="font-semibold text-[var(--color-foreground)]">{s.title}</p>
                    <p className="text-[11px] text-[var(--color-muted-foreground)]">{s.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Mode Editor SQL & Safe Guard */}
        <section className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
            <div className="mb-2 flex items-center gap-2 font-semibold text-[var(--color-foreground)]">
              <Terminal className="h-4 w-4 text-[var(--color-accent)]" />
              Kontrol Penuh Tipe SQL & Struktur
            </div>
            <p className="leading-relaxed text-[var(--color-muted-foreground)]">
              Menampilkan tipe SQL asli (`VARCHAR(255)`, `BIGINT`, `JSONB`), form cerdas otomatis (pilihan FK & Auto-Hash password), kontrol penuh Storage Engine, Collation, Indeks Komposit, Partisi, Explain Query, hingga Mode Puzzle SQL visual.
            </p>
          </div>
          <div className="rounded-lg border border-[var(--color-destructive)]/40 bg-[var(--color-card)] p-4 text-xs">
            <div className="mb-2 flex items-center gap-2 font-semibold text-[var(--color-foreground)]">
              <ShieldAlert className="h-4 w-4 text-[var(--color-destructive)]" />
              Perlindungan Safe Guard
            </div>
            <p className="leading-relaxed text-[var(--color-muted-foreground)]">
              Perintah berisiko seperti `DROP`, `TRUNCATE`, `DELETE`/`UPDATE` tanpa `WHERE` otomatis ditahan untuk konfirmasi, serta hapus database/tabel wajib mengetik nama target.
            </p>
          </div>
        </section>

        {/* Pencarian & Filter Katalog Fitur */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[var(--color-foreground)]">
                Katalog Fitur Lengkap
              </h2>
              <p className="text-xs text-[var(--color-muted-foreground)]">
                Cari fitur tertentu atau filter berdasarkan kategori area kerja.
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--color-muted-foreground)]" />
              <input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Cari fitur (misal: import, hash, diff)..."
                className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-card)] py-2 pl-9 pr-3 text-xs text-[var(--color-foreground)]"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: 'Semua Fitur' },
                { id: 'data', label: 'Data Browser' },
                { id: 'schema', label: 'Struktur & ERD' },
                { id: 'sql_ai', label: 'SQL & AI Agent' },
                { id: 'db_ops', label: 'Operasi & Impor' },
                { id: 'objects_users', label: 'Objek & User' },
                { id: 'server_tools', label: 'Server & Diff' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedCategory(f.id)}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  selectedCategory === f.id
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-on-accent)]'
                    : 'border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredCategories.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-card)] p-8 text-center text-xs text-[var(--color-muted-foreground)]">
              Tidak ada fitur yang cocok dengan kata kunci "{searchText}".
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {filteredCategories.map((cat) => {
                const Icon = cat.icon;
                return (
                  <div
                    key={cat.id}
                    className="flex flex-col justify-between rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-5"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--color-muted)] text-[var(--color-accent)]">
                            <Icon className="h-4 w-4" />
                          </div>
                          <div>
                            <h3 className="text-sm font-bold text-[var(--color-foreground)]">
                              {cat.title}
                            </h3>
                            <p className="text-[11px] text-[var(--color-muted-foreground)]">
                              {cat.subtitle}
                            </p>
                          </div>
                        </div>
                        {isConnected && cat.targetTab && onJumpToTab && (
                          <button
                            type="button"
                            onClick={() => onJumpToTab(cat.targetTab!)}
                            className="shrink-0 rounded border border-[var(--color-accent)]/60 px-2.5 py-1 text-[11px] font-semibold text-[var(--color-accent)] hover:bg-[var(--color-accent)]/10"
                          >
                            {cat.targetLabel}
                          </button>
                        )}
                      </div>

                      <ul className="space-y-2 border-t border-[var(--color-border)]/70 pt-3 text-xs">
                        {cat.items.map((item) => (
                          <li key={item.name} className="flex items-start gap-2">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" />
                            <div>
                              <span className="font-semibold text-[var(--color-foreground)]">
                                {item.name}:{' '}
                              </span>
                              <span className="text-[var(--color-muted-foreground)]">
                                {item.desc}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Matriks Dukungan Engine */}
        <section className="space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-5">
          <div>
            <h2 className="text-base font-bold text-[var(--color-foreground)]">
              Matriks Dukungan per Engine Database
            </h2>
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Ringkasan kemampuan yang tersedia untuk MySQL/MariaDB, PostgreSQL, dan SQLite.
            </p>
          </div>
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
                <tr>
                  <th className="px-4 py-2.5">Fitur</th>
                  <th className="px-4 py-2.5">MySQL / MariaDB</th>
                  <th className="px-4 py-2.5">PostgreSQL</th>
                  <th className="px-4 py-2.5">SQLite</th>
                </tr>
              </thead>
              <tbody>
                {ENGINE_MATRIX.map((row) => (
                  <tr
                    key={row.feature}
                    className="border-b border-[var(--color-border)]/60 last:border-b-0"
                  >
                    <td className="px-4 py-2 font-medium text-[var(--color-foreground)]">
                      {row.feature}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] text-[var(--color-accent)]">
                      {row.mysql}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] text-sky-400">
                      {row.postgres}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                      {row.sqlite}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Pintasan Bantuan AI & Keamanan */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-5 text-xs">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--color-muted)] text-[var(--color-accent)]">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-[var(--color-foreground)]">
                Butuh bantuan membuat tabel atau query?
              </p>
              <p className="mt-0.5 text-[var(--color-muted-foreground)]">
                Gunakan tombol <strong>AI Agent</strong> di header workspace (dengan API Key Gemini) atau gunakan <strong>Impor DB (.sql)</strong> & <strong>Preset Laragon/XAMPP</strong> di halaman koneksi.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {isConnected && onJumpToTab && (
              <>
                <button
                  type="button"
                  onClick={() => onJumpToTab('db_import')}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 font-medium hover:bg-[var(--color-muted)]"
                >
                  <Upload className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                  Impor DB (.sql)
                </button>
                <button
                  type="button"
                  onClick={() => onJumpToTab('users')}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 font-medium hover:bg-[var(--color-muted)]"
                >
                  <Users className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                  Kelola User
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)]"
            >
              {isConnected ? 'Kembali ke Workspace' : 'Hubungkan Database Sekarang'}
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
