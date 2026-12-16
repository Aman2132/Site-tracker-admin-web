"use client";

import { EntityName } from "@/components/domain/EntityName";
import { describePhotoDeletion } from "@/lib/auditText";
import { CheckSquare, Check, Crosshair, Download, Film, ImageIcon, Images, Loader2, Search, Trash2, UserRound, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { DeletePhotosDialog } from "@/components/domain/DeletePhotosDialog";
import { TextInput } from "@/components/domain/FormBits";
import { Lightbox } from "@/components/domain/Lightbox";
import { PageHeader } from "@/components/domain/PageHeader";
import { EmptyState } from "@/components/domain/Panel";
import { PersonAvatar } from "@/components/domain/PersonAvatar";
import { PhotoThumb } from "@/components/domain/PhotoThumb";
import { SegmentedControl } from "@/components/domain/SegmentedControl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatDay } from "@/lib/format";
import { DAY, dayStart } from "@/lib/time";
import { attempt, useLiveStore, useLookups, useNow } from "@/lib/store";
import { defaultSiteAmong } from "@/lib/prefs";
import { exportPhotosToZip } from "@/lib/photoExport";
import { cn } from "@/lib/utils";

import type { SitePhoto } from "@/types/domain";

type Range = "today" | "7d" | "all";
type Media = "all" | "photo" | "video";

function dayLabel(day: number) {
  const today = dayStart(Date.now());
  if (day === today) return "Today";
  if (day === today - DAY) return "Yesterday";
  return formatDay(day);
}

export function PhotosView({ initialSite }: { initialSite?: string }) {
  const { photos, sites, crew, projects, deletePhotos } = useLiveStore();
  const [exporting, setExporting] = useState(false);

  const { personById, siteById } = useLookups();
  const now = useNow();
  const [site, setSite] = useState<string>(() => (initialSite && sites.some(s => s.id === initialSite) ? initialSite : defaultSiteAmong(sites)));
  const [person, setPerson] = useState("all");
  const [range, setRange] = useState<Range>("7d");
  const [media, setMedia] = useState<Media>("all");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** Photos waiting on the delete confirmation. */
  const [pendingDelete, setPendingDelete] = useState<SitePhoto[]>([]);
  const [deleting, setDeleting] = useState(false);

  const handleExport = async (photosToExport: SitePhoto[]) => {
    if (photosToExport.length === 0) {
      toast.error("No photos to export.");
      return;
    }
    setExporting(true);
    try {
      toast.loading(`Starting export of ${photosToExport.length} photos…`, { id: "export-zip" });
      await exportPhotosToZip(photosToExport, {
        sites,
        projects,
        crew,
        onProgress: p => {

          toast.loading(`${p.message} (${p.percent}%)`, { id: "export-zip" });
        },
      });
      toast.success(`Export complete: ${photosToExport.length} photos zipped!`, { id: "export-zip" });
    } catch (err) {
      console.error("Export failed:", err);
      toast.error(err instanceof Error ? err.message : "Export failed.", { id: "export-zip" });
    } finally {
      setExporting(false);

    }
  };

  /** Every filter but the site: the site chips count from this, so each chip shows what clicking it would show. */
  const beforeSite = useMemo(() => {
    const today = dayStart(now);
    const from = range === "today" ? today : range === "7d" ? today - 6 * DAY : 0;
    const q = query.trim().toLowerCase();
    return photos.filter(
      p =>
        p.takenAt >= from &&
        (person === "all" || p.personId === person) &&
        (media === "all" || p.mediaType === media) &&
        (!q || p.task.toLowerCase().includes(q) || p.note?.toLowerCase().includes(q) || personById.get(p.personId)?.name.toLowerCase().includes(q))
    );
  }, [photos, person, range, media, query, personById, now]);
  const filtered = useMemo(() => beforeSite.filter(p => site === "all" || p.siteId === site), [beforeSite, site]);

  const groups = useMemo(() => {
    const map = new Map<number, SitePhoto[]>();
    for (const p of filtered) {
      const d = dayStart(p.takenAt);
      map.set(d, [...(map.get(d) ?? []), p]);
    }
    return [...map.entries()].sort((a, b) => b[0] - a[0]);
  }, [filtered]);

  const contributors = new Set(filtered.map(p => p.personId)).size;
  const precise = filtered.length ? filtered.filter(p => p.accuracy <= 20).length / filtered.length : 0;
  const selectedPerson = person === "all" ? null : personById.get(person);
  const hasFilters = site !== "all" || person !== "all" || media !== "all" || query !== "";
  const photographers = crew.filter(c => photos.some(p => p.personId === c.id));

  const toggle = (photo: SitePhoto) =>
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(photo.id)) next.delete(photo.id);
      else next.add(photo.id);
      return next;
    });
  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };

  const confirmDelete = async () => {
    setDeleting(true);
    const outcome = await attempt("Deleting photos", () => deletePhotos(pendingDelete), {
      targetType: "photo",
      targetId: pendingDelete.length === 1 ? pendingDelete[0].id : undefined,
      changes: describePhotoDeletion(pendingDelete, id => personById.get(id)?.name, id => siteById.get(id)?.name),
    });
    setDeleting(false);
    setPendingDelete([]);
    if (!outcome) return;
    const { deleted, failed } = outcome.value;
    if (deleted.length) {
      toast.success(`${deleted.length} ${deleted.length === 1 ? "photo" : "photos"} deleted`, {
        description: "File, thumbnail and record are all gone.",
      });
      setOpenId(null);
      setSelected(previous => new Set([...previous].filter(id => !deleted.includes(id))));
    }
    if (failed.length) {
      toast.error(`${failed.length} could not be deleted`, { description: failed[0].reason });
    }
  };

  return (
    <>
      <PageHeader
        title="Photos"
        description="Every geotagged capture, filed by site and by who took it. Thumbnails load first; the full-resolution original loads when you open one."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {selecting ? (
              <>
                <Button variant="outline" size="lg" className="bg-card" onClick={() => setSelected(new Set(filtered.map(p => p.id)))}>
                  <CheckSquare /> Select all {filtered.length}
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  className="bg-card"
                  disabled={selected.size === 0 || exporting}
                  onClick={() => handleExport(filtered.filter(p => selected.has(p.id)))}
                >
                  {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download />} Export {selected.size || ""}
                </Button>
                <Button
                  variant="destructive"
                  size="lg"
                  disabled={selected.size === 0 || exporting}
                  onClick={() => setPendingDelete(filtered.filter(p => selected.has(p.id)))}
                >
                  <Trash2 /> Delete {selected.size || ""}
                </Button>
                <Button variant="ghost" size="lg" onClick={stopSelecting}>
                  Done
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" size="lg" className="bg-card" onClick={() => setSelecting(true)}>
                  <CheckSquare /> Select
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  className="bg-card"
                  disabled={filtered.length === 0 || exporting}
                  onClick={() => handleExport(filtered)}
                >
                  {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download />} Export {filtered.length}
                </Button>
              </>
            )}
          </div>
        }
      />

      {/* Site chips */}
      <div className="-mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-thin">
        {[{ id: "all", name: "All sites", color: "var(--primary)" }, ...sites].map(s => {
          const active = site === s.id;
          const count = s.id === "all" ? beforeSite.length : beforeSite.filter(p => p.siteId === s.id).length;
          return (
            <motion.button
              key={s.id}
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setSite(s.id)}
              className={cn(
                "relative inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-colors",
                active ? "border-transparent text-white" : "border-border bg-card text-muted-foreground hover:text-foreground"
              )}
            >
              {active && (
                <motion.span
                  layoutId="site-chip"
                  className="absolute inset-0 rounded-xl shadow-glow"
                  style={{ backgroundColor: s.color }}
                  transition={{ type: "spring", stiffness: 380, damping: 32 }}
                />
              )}
              <span className="relative flex items-center gap-2">
                {!active && <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} />}
                <EntityName kind="site">{s.name}</EntityName>
                <span className={cn("rounded-md px-1.5 text-[11px] font-bold", active ? "bg-white/20" : "bg-muted")}>{count}</span>
              </span>
            </motion.button>
          );
        })}
      </div>

      <div className="surface mb-6 flex flex-col gap-3 rounded-2xl p-3 lg:flex-row lg:items-center">
        <div className="relative flex-1 lg:max-w-80">
          <Search className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <TextInput placeholder="Search task or person" className="h-10 pl-10" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="lg" className="h-10 rounded-xl" />}>
              {selectedPerson ? <PersonAvatar person={selectedPerson} size="xs" /> : <UserRound />}
              {selectedPerson ? selectedPerson.name : "Everyone"}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 w-60">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Taken by</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={person} onValueChange={v => setPerson(String(v))}>
                  <DropdownMenuRadioItem value="all">Everyone</DropdownMenuRadioItem>
                  {photographers.map(c => (
                    <DropdownMenuRadioItem key={c.id} value={c.id}>
                      <PersonAvatar person={c} size="xs" /> {c.name}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <SegmentedControl
            value={media}
            onChange={setMedia}
            options={[
              { value: "all", label: "All" },
              { value: "photo", label: <ImageIcon className="size-4" aria-label="Photos" /> },
              { value: "video", label: <Film className="size-4" aria-label="Videos" /> },
            ]}
          />
          <SegmentedControl
            value={range}
            onChange={setRange}
            options={[
              { value: "today", label: "Today" },
              { value: "7d", label: "7 days" },
              { value: "all", label: "All" },
            ]}
          />
        </div>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Images className="size-4 text-primary" /> <b className="text-foreground">{filtered.length}</b> captures
        </span>
        <span className="inline-flex items-center gap-1.5">
          <UserRound className="size-4 text-primary" /> <b className="text-foreground">{contributors}</b> people
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Crosshair className="size-4 text-success" /> <b className="text-foreground">{Math.round(precise * 100)}%</b> precise GPS (±20 m)
        </span>
        <AnimatePresence>
          {hasFilters && (
            <motion.button
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              type="button"
              onClick={() => {
                setSite("all");
                setPerson("all");
                setMedia("all");
                setQuery("");
              }}
              className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-accent"
            >
              <X className="size-3.5" /> Clear filters
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {groups.length === 0 ? (
        <EmptyState icon={<Images className="size-6" />} title="No photos match" description="Try widening the date range or clearing filters." />
      ) : (
        <div className="space-y-8">
          {groups.map(([day, items], groupIndex) => (
            <section key={day}>
              <div className="sticky top-[72px] z-10 -mx-2 mb-3 flex items-center gap-3 bg-background/85 px-2 py-2 backdrop-blur">
                <h2 className="text-base font-semibold">{dayLabel(day)}</h2>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold text-muted-foreground">{items.length}</span>
                <span className="h-px flex-1 bg-border" />
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-primary"
                  onClick={() => toast.success(`Day report queued`, { description: `${items.length} photos from ${dayLabel(day)} → PDF.` })}
                >
                  <Check className="size-3.5" /> Day report
                </button>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
                {items.map((p, i) => (
                  <PhotoThumb
                    key={p.id}
                    photo={p}
                    index={i}
                    priority={groupIndex === 0 && i < 2}
                    onOpen={ph => setOpenId(ph.id)}
                    selecting={selecting}
                    selected={selected.has(p.id)}
                    onToggle={toggle}
                    className="aspect-[4/3]"
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <Lightbox
        photos={filtered}
        openId={openId}
        onClose={() => setOpenId(null)}
        onChange={setOpenId}
        onDelete={photo => setPendingDelete([photo])}
      />
      <DeletePhotosDialog
        count={pendingDelete.length}
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete([])}
      />
    </>
  );
}
