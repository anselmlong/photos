"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { VideoClip } from "@/lib/media";

interface AutoVideoProps {
  video: VideoClip;
  className?: string;
  /** Show native controls (e.g. inside a modal). Default: ambient muted loop. */
  controls?: boolean;
  /** Eager hero clip vs. lazy in-feed. */
  priority?: boolean;
}

/**
 * Ambient autoplay video: muted, looped, plays-inline, poster fallback.
 * Pauses when scrolled out of view (perf) and fully disables autoplay when the
 * user prefers reduced motion — falling back to the poster image.
 */
export function AutoVideo({ video, className, controls = false, priority }: AutoVideoProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const [near, setNear] = useState(Boolean(priority || controls));

  // Browsers fetch every poster (and, with metadata, part of every clip) straight away, however far down the page it is.
  // Watch the section, not the video: the film rail clips its clips, so the next one along would never count as near.
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setNear(true);
      },
      { rootMargin: "50% 0px" }
    );
    io.observe(el.closest("section") ?? el);
    return () => io.disconnect();
  }, [near]);

  useEffect(() => {
    const el = ref.current;
    if (!el || controls) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return; // leave paused, poster shows

    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) el.play().catch(() => {});
        else el.pause();
      },
      { threshold: 0.15 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [controls]);

  return (
    <video
      ref={ref}
      poster={near ? video.poster : undefined}
      className={cn("h-full w-full object-cover", className)}
      muted={!controls}
      loop={!controls}
      playsInline
      controls={controls}
      autoPlay={controls}
      preload={priority ? "auto" : near ? "metadata" : "none"}
      width={video.width}
      height={video.height}
    >
      <source src={video.clip} type="video/mp4" />
    </video>
  );
}
