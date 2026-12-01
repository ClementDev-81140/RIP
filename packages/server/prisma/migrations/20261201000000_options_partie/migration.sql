-- Options de partie (jalon M10-bis) : carte, joueurs au plus et durée du tour de chaque salon,
-- couleur de chaque joueur. Les salons d'avant jouaient sur Vaour, à 8 joueurs au plus, avec des
-- tours de 30 s, et la couleur d'un joueur était sa position dans le salon.

-- AlterTable
ALTER TABLE "Room" ADD COLUMN     "map" TEXT NOT NULL DEFAULT 'vaour',
ADD COLUMN     "maxPlayers" INTEGER NOT NULL DEFAULT 8,
ADD COLUMN     "turnSeconds" INTEGER NOT NULL DEFAULT 30;

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "color" INTEGER;
UPDATE "Player" SET "color" = "position";
ALTER TABLE "Player" ALTER COLUMN "color" SET NOT NULL;
