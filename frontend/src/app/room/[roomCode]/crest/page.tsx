"use client";

import React, { useEffect, use } from "react";
import { useRouter } from "next/navigation";
import { useAuctionStore } from "@/stores/auction.store";
import { useAuthStore } from "@/stores/auth.store";
import { CrestAuctionScreen } from "@/components/crest/CrestAuctionScreen";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { crestRedirect } from "@/lib/crest";
import "../../../auction/[roomCode]/auction.css";

/** Dedicated crest auction room: /room/[roomCode]/crest. The server phase decides where every client belongs. */
export default function CrestRoomPage({ params }: { params: Promise<{ roomCode: string }> }) {
  const roomCode = use(params).roomCode.toUpperCase();
  const router = useRouter();
  const { user } = useAuthStore();
  const snapshot = useAuctionStore((s) => s.snapshot);
  const liveError = useAuctionStore((s) => s.bidErrorNotice);
  const roomMissing = useAuctionStore((s) => s.roomMissing);

  useEffect(() => {
    useAuctionStore.getState().initAuction(roomCode);
  }, [roomCode]);

  // All connected clients leave together when the backend phase becomes PLAYER_AUCTION (status RUNNING).
  const target = snapshot ? crestRedirect(snapshot, roomCode) : null;
  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);

  if (roomMissing) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20">
        <ErrorState title="Room Not Found" message="Room does not exist." />
      </div>
    );
  }
  if (!snapshot || target) {
    return liveError && !snapshot ? (
      <div className="mx-auto max-w-xl px-4 py-20">
        <ErrorState title="Crest auction unavailable" message={liveError} onRetry={() => { useAuctionStore.getState().leaveAuction(); useAuctionStore.getState().initAuction(roomCode); }} />
      </div>
    ) : (
      <div className="mx-auto max-w-7xl space-y-4 px-4 py-10 sm:px-6 lg:px-8" role="status" aria-label="Loading crest auction">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }
  const isHost = !!user && user.id === snapshot.host.userId;
  return <CrestAuctionScreen roomCode={roomCode} snapshot={snapshot} isHost={isHost} />;
}
