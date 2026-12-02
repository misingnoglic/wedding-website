-- CreateTable
CREATE TABLE "Recommendation" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "neighborhood" TEXT NOT NULL DEFAULT '',
    "note" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "googleMapsUrl" TEXT NOT NULL,
    "isFeatured" BOOLEAN NOT NULL DEFAULT false,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Recommendation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Recommendation_googleMapsUrl_key" ON "Recommendation"("googleMapsUrl");

-- CreateIndex
CREATE INDEX "Recommendation_isPublished_sortOrder_idx" ON "Recommendation"("isPublished", "sortOrder");

-- CreateIndex
CREATE INDEX "Recommendation_category_idx" ON "Recommendation"("category");

-- CreateIndex
CREATE INDEX "Recommendation_area_idx" ON "Recommendation"("area");


-- Seed initial Cabo recommendations (idempotent)
INSERT INTO "Recommendation" ("id", "name", "category", "area", "neighborhood", "note", "tags", "lat", "lng", "googleMapsUrl", "isFeatured", "isPublished", "sortOrder", "createdAt", "updatedAt")
VALUES
('rec_manta-by-enrique-olvera', 'Manta by Enrique Olvera', 'dining', 'csl', 'At The Cape Hotel', 'A Michelin Guide restaurant located in the Cape Hotel and operated by Enrique Olvera, a famous Mexican Michelin-star chef that runs Pujol in Mexico City. The food is Mexican with Japanese and Peruvian influences. There are both à la carte options and set menus. The audience is definitely omnivores, although they are very accommodating of vegetarians.', ARRAY['Michelin Guide', 'At The Cape', 'Fine Dining']::TEXT[], 22.8985999, -109.8698936, 'https://maps.app.goo.gl/8mPxmeQttvJs2p3c7', true, true, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_sead-soul-to-table', 'Sead Soul to Table', 'dining', 'csl', 'Misiones del Cabo · Near The Cape', 'A healthy option located close to the Cape Hotel. It has excellent vegan/vegetarian and gluten free options.', ARRAY['Healthy', 'Vegan / GF', 'Near The Cape']::TEXT[], 22.8991997, -109.8668505, 'https://maps.app.goo.gl/zRMpU1kfBSgpfxZ59', true, true, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_jazz-on-the-rocks', 'Jazz on the Rocks', 'drinks', 'csl', 'Misiones del Cabo · Near The Cape', 'A jazz bar located near the Cape Hotel that offers a full menu and bar. Some tables may have minimum consumption requirements.', ARRAY['Live Jazz', 'Cocktails', 'Near The Cape']::TEXT[], 22.8974606, -109.8680357, 'https://maps.app.goo.gl/qJ4tffyBNsSX9QAG6', true, true, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_las-guacamayas-csl', 'Las Guacamayas (Cabo San Lucas)', 'tacos', 'csl', 'Downtown Cabo San Lucas', 'An affordable Mexican restaurant with a huge menu. There''s a cute courtyard that often has live music.', ARRAY['Affordable', 'Live Music', 'Courtyard']::TEXT[], 22.8849269, -109.913053, 'https://maps.app.goo.gl/onJ8XosvdGDDCXvLA', true, true, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_wicked-pizza', 'Wicked Pizza', 'dining', 'csl', 'Downtown Cabo San Lucas', 'One of the only restaurants that does reasonable delivery to the Cape Hotel. The pizza is a reasonable price, and very large, so it''s great to split with your family. It is definitely not NYC level pizza, but it''s good if you just want to chill in your hotel room.', ARRAY['Pizza', 'Delivers to The Cape', 'Casual']::TEXT[], 22.8817876, -109.9124375, 'https://maps.app.goo.gl/geF67KtayUA3urm19', true, true, 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_flora-farms', 'Flora Farms', 'dining', 'sjd', 'San José del Cabo', 'A very popular Cabo farm-to-table restaurant. The menu is Italian/Mediterranean inspired and changes often. It''s located on a beautiful farm that is popular with weddings.', ARRAY['Farm-to-Table', 'Reservations', 'San José']::TEXT[], 23.079463, -109.676935, 'https://maps.app.goo.gl/a5nd3nfYmf5BVTpn9', true, true, 50, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_el-huerto-farm-to-table', 'El Huerto Farm to Table', 'dining', 'csl', 'El Tezal · Near The Cape', NULL, ARRAY['Farm-to-Table', 'Reservations']::TEXT[], 22.9102586, -109.8944801, 'https://maps.app.goo.gl/qU7gZUoo2azzx7rN7', false, true, 60, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_sur-beach-house', 'SUR Beach House', 'beach', 'csl', 'Médano Beach', NULL, ARRAY['Beachfront', 'Day Club']::TEXT[], 22.8884177, -109.9039756, 'https://maps.app.goo.gl/DTJd3tLdbGoUwwYX7', false, true, 70, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_bagatelle-los-cabos', 'Bagatelle Los Cabos', 'beach', 'csl', 'Médano Beach', NULL, ARRAY['Beach Club', 'Lively']::TEXT[], 22.8819287, -109.9063044, 'https://maps.app.goo.gl/RRda9eu5XLrnvnME6', false, true, 80, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_the-rooftop-360', 'The Rooftop 360', 'drinks', 'csl', 'Médano Beach', NULL, ARRAY['Sunset Views', 'Cocktails']::TEXT[], 22.8871786, -109.9064719, 'https://maps.app.goo.gl/LN6HsBoQVDokpuhf8', false, true, 90, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_el-peregrino', 'El Peregrino', 'dining', 'csl', 'Downtown Cabo San Lucas', NULL, ARRAY['Dinner', 'Patio']::TEXT[], 22.8885546, -109.9133795, 'https://maps.app.goo.gl/4C9t6Fjjn5htMThB7', false, true, 100, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_craft-cabo-san-lucas', 'Craft Cabo San Lucas | Open Fire Kitchen', 'dining', 'csl', 'Médano Beach', NULL, ARRAY['Open Fire', 'Dinner']::TEXT[], 22.8891621, -109.9043708, 'https://maps.app.goo.gl/cZbaxVRSAerSz8T76', false, true, 110, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_la-lupita-csl', 'La Lupita Taco & Mezcal (CSL)', 'tacos', 'csl', 'Médano Beach', NULL, ARRAY['Tacos', 'Mezcal']::TEXT[], 22.888993, -109.9059691, 'https://maps.app.goo.gl/smLAXrJVqFrPjW5G6', false, true, 120, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_guss-tacos', 'Guss Tacos', 'tacos', 'csl', 'Downtown Cabo San Lucas', NULL, ARRAY['Street Tacos', 'Casual']::TEXT[], 22.8853107, -109.9127654, 'https://maps.app.goo.gl/pwCbDcNpTcCWyxfGA', false, true, 130, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_brunos-marina', 'Bruno''s Marina Restaurant', 'dining', 'csl', 'Cabo Marina', NULL, ARRAY['Marina', 'Seafood']::TEXT[], 22.8826732, -109.910471, 'https://maps.app.goo.gl/SsdUYArS718Tj5AR8', false, true, 140, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_the-place-at-cabo', 'The Place At Cabo', 'dining', 'csl', 'Downtown Cabo San Lucas', NULL, ARRAY[]::TEXT[], 22.8839108, -109.9113381, 'https://maps.app.goo.gl/rY1NJAXxM4GTsyHX8', false, true, 150, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_outpost', 'Outpost', 'drinks', 'csl', 'Downtown Cabo San Lucas', NULL, ARRAY['Cocktails', 'Dinner']::TEXT[], 22.8805474, -109.9131891, 'https://maps.app.goo.gl/UZ5YdugwLWo5SAq68', false, true, 160, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_amaranto-coffee', 'Amaranto Coffee & Boba Tea', 'coffee', 'csl', 'Downtown Cabo San Lucas', NULL, ARRAY['Coffee', 'Boba']::TEXT[], 22.8843383, -109.9120786, 'https://maps.app.goo.gl/Q5V9g9sXgn83bsv88', false, true, 170, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_fresko-la-comer', 'Fresko La Comer', 'essentials', 'csl', 'El Tezal · Near The Cape', NULL, ARRAY['Groceries', 'Near The Cape']::TEXT[], 22.9071605, -109.866689, 'https://maps.app.goo.gl/rKNUp9U3ZQtJm4A4A', false, true, 180, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_walmart-csl', 'Walmart Cabo San Lucas', 'essentials', 'csl', 'Cabo San Lucas', NULL, ARRAY['Essentials', 'Sunscreen & Snacks']::TEXT[], 22.9030535, -109.9000235, 'https://maps.app.goo.gl/k4ntfk3ma67PCpo76', false, true, 190, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_gallery-district-sjd', 'Gallery District, San José del Cabo', 'explore', 'sjd', 'Centro · San José del Cabo', NULL, ARRAY['Art Walk', 'Strolling', 'Shopping']::TEXT[], 23.0624234, -109.6970861, 'https://maps.app.goo.gl/KPbTfFaNmAMTorTS6', false, true, 200, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_sage-baja', 'SAGE Baja', 'dining', 'sjd', 'Gallery District · San José del Cabo', NULL, ARRAY['Baja Cuisine', 'Dinner']::TEXT[], 23.0636441, -109.6963298, 'https://maps.app.goo.gl/DVw5RSFjeNXzRFZj9', false, true, 210, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_drift-kitchen-mezcal', 'Drift Kitchen + Mezcal Bar', 'drinks', 'sjd', 'Gallery District · San José del Cabo', NULL, ARRAY['Mezcal', 'Courtyard']::TEXT[], 23.0632048, -109.6956232, 'https://maps.app.goo.gl/dj74RtXThbC6CwyUA', false, true, 220, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_la-lupita-sjd', 'La Lupita Taco & Mezcal (San José)', 'tacos', 'sjd', 'Gallery District · San José del Cabo', NULL, ARRAY['Tacos', 'Mezcal', 'Original Location']::TEXT[], 23.0630872, -109.6964495, 'https://maps.app.goo.gl/CQaB5jaXHkNr814N7', false, true, 230, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_cielomar-rooftop', 'Cielomar Rooftop', 'drinks', 'sjd', 'Hotel Zone · San José del Cabo', NULL, ARRAY['Rooftop', 'Sunset']::TEXT[], 23.0446664, -109.6984708, 'https://maps.app.goo.gl/Ep9T3HsqhqKta1Kk9', false, true, 240, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_lateral-crudo-y-asado', 'Lateral Crudo y Asado', 'dining', 'sjd', 'Hotel Zone · San José del Cabo', NULL, ARRAY['Crudo', 'Grill']::TEXT[], 23.0435847, -109.7035992, 'https://maps.app.goo.gl/Hw4afcRrx35WhNJA7', false, true, 250, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_las-guacamayas-sjd', 'Las Guacamayas (San José del Cabo)', 'tacos', 'sjd', 'San José del Cabo', NULL, ARRAY['Tacos', 'Casual']::TEXT[], 23.0604217, -109.705701, 'https://maps.app.goo.gl/1cphwqrkV7pRRmDJ8', false, true, 260, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_el-jalisciense-birrieria', 'El Jalisciense Birriería', 'tacos', 'sjd', 'San José del Cabo', NULL, ARRAY['Birria', 'Local Favorite']::TEXT[], 23.0596877, -109.7051849, 'https://maps.app.goo.gl/5QHVf9DgoA5dA8Ki9', false, true, 270, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('rec_el-ahorcado-the-hangman', 'El Ahorcado / The Hangman', 'tacos', 'sjd', 'San José del Cabo', NULL, ARRAY['Tacos', 'Local Spot']::TEXT[], 23.0585785, -109.7069187, 'https://maps.app.goo.gl/sNnpJ1cfFawShZ9t5', false, true, 280, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("googleMapsUrl") DO NOTHING;
