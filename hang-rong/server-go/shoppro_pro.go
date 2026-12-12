package main

// AI Shop & Neighbor Marketplace Pro (file MỚI, chung 1 server Go).
// Tái sử dụng Player ID/Wallet/Inventory hiện có (account.Cash/Inventory —
// KHÔNG ví/kho thứ hai), chợ ký gửi cũ (social.go market*) giữ nguyên.
// Mọi mua bán server-authoritative nguyên tử dưới hub.mu + shopproMu:
// validate tiền/tồn -> trừ/cộng -> ledger bất biến -> thông báo, idempotency
// theo txId (ghi trùng bị chặn), 2 người mua món cuối chỉ 1 thành công.
// Lưu bền SHOPPRO_DATA_FILE (mặc định ./hangrong-shoppro.json).
// Schema PostgreSQL 27 bảng: docs/shop-pro/schema.sql (giao .sql, chạy
// snapshot JSON — không tuyên bố Postgres).
//
// ĐIỂM NỐI CẦN PHÊ DUYỆT (file cũ, chưa sửa — docs/shop-pro/INTEGRATION.md):
//  1. main.go mux: /shop-pro/ + /marketplace/ -> h.handleShopProHTTP
//  2. social.go dispatch: action tiền tố "shp" -> h.shopProLocked
// Chưa nối: REST 404, action shp* unknown_action; client báo rõ.

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"sort"
	"strings"
	"sync"
	"time"
)

var shpShopTypes = []string{"ganh-hang", "xe-day", "sap-cho", "ki-ot", "cua-hang",
	"quan-an", "ca-phe", "tiem-banh", "sieu-thi-mini", "cua-hang-thoi-trang",
	"tiem-hoa", "nha-sach", "showroom"}

var shpCategories = []string{"an-uong", "do-uong", "trai-cay", "rau-cu", "thit-ca",
	"banh-keo", "gia-vi", "thoi-trang", "giay-dep", "my-pham", "do-gia-dung",
	"dien-tu", "sach-vo", "do-choi", "hoa-cay", "thu-cong", "dac-san",
	"do-uong-co-con", "thuc-pham-kho", "khac"}

var shpNpcKinds = []string{"hoc-sinh", "cong-nhan", "noi-tro", "dan-van-phong",
	"khach-du-lich", "ba-noi-tro-ky-tinh", "sinh-vien", "tai-xe", "khach-vip"}

// Giá gốc chợ đầu mối phía server (client không quyết giá).
var shpWholesale = map[string]int64{
	"tra-da": 1000, "banh-mi": 8000, "kem-chuoi": 4000, "nuoc-mia": 5000,
	"ca-phe": 12000, "pho": 20000, "com-tam": 18000, "xoai": 15000,
	"cam": 12000, "dua-hau": 10000, "banh-trang": 6000, "che": 7000,
}

func shpBasePrice(itemID string) int64 {
	if p, ok := shpWholesale[itemID]; ok {
		return p * 2
	}
	return 10000
}

type shpDisplay struct {
	ItemID   string `json:"itemId"`
	Category string `json:"category"`
	Qty      int    `json:"qty"` // <= tồn kho thật, kiểm khi trưng bày + khi bán
	Price    int64  `json:"price"`
	Discount int    `json:"discount"` // %
	Slot     int    `json:"slot"`     // kệ grid snap
	Featured bool   `json:"featured"`
}

type shpShop struct {
	Owner     string        `json:"owner"`
	Name      string        `json:"name"`
	Type      string        `json:"type"`
	Level     int           `json:"level"`
	District  string        `json:"district"`
	Employees []string      `json:"employees"`
	Displays  []*shpDisplay `json:"displays"`
	Sales     int64         `json:"sales"`
	Orders    int           `json:"orders"`
	CreatedAt int64         `json:"createdAt"`
}

type shpLedger struct {
	ID     string `json:"id"`
	TxID   string `json:"txId"`
	Kind   string `json:"kind"`
	From   string `json:"from"`
	To     string `json:"to"`
	ItemID string `json:"itemId"`
	Qty    int    `json:"qty"`
	Amount int64  `json:"amount"`
	TS     int64  `json:"ts"`
}

type shpOrder struct {
	ID     string `json:"id"`
	Buyer  string `json:"buyer"`
	Seller string `json:"seller"`
	ItemID string `json:"itemId"`
	Qty    int    `json:"qty"`
	Total  int64  `json:"total"`
	Status string `json:"status"` // pending|confirmed|preparing|shipping|delivered|completed|cancelled|refunded|disputed
	TS     int64  `json:"ts"`
}

type shpListing struct {
	ID     string `json:"id"`
	Seller string `json:"seller"`
	ItemID string `json:"itemId"`
	Qty    int    `json:"qty"` // đã khóa khỏi kho khi đăng
	Price  int64  `json:"price"`
	TS     int64  `json:"ts"`
}

type shpAuction struct {
	ID      string `json:"id"`
	Seller  string `json:"seller"`
	ItemID  string `json:"itemId"`
	Qty     int    `json:"qty"` // đã khóa
	Start   int64  `json:"start"`
	BestBid int64  `json:"bestBid"`
	BestBy  string `json:"bestBy"`
	EndsAt  int64  `json:"endsAt"`
	Settled bool   `json:"settled"`
}

type shpTrade struct {
	ID       string         `json:"id"`
	A        string         `json:"a"`
	B        string         `json:"b"`
	OfferA   map[string]int `json:"offerA"`
	OfferB   map[string]int `json:"offerB"`
	CashA    int64          `json:"cashA"`
	CashB    int64          `json:"cashB"`
	LockA    bool           `json:"lockA"`
	LockB    bool           `json:"lockB"`
	ConfirmA bool           `json:"confirmA"`
	ConfirmB bool           `json:"confirmB"`
	Done     bool           `json:"done"`
}

type shpReview struct {
	From  string `json:"from"`
	To    string `json:"to"`
	Stars int    `json:"stars"`
	Text  string `json:"text"`
	TxID  string `json:"txId"`
	TS    int64  `json:"ts"`
}

type shpNotify struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	From string `json:"from"`
	Text string `json:"text"`
	TS   int64  `json:"ts"`
	Read bool   `json:"read"`
}

type shpStore struct {
	Shops      map[string]*shpShop     `json:"shops"`
	Ledger     []*shpLedger            `json:"ledger"`
	TxIDs      map[string]bool         `json:"txIds"`
	Orders     []*shpOrder             `json:"orders"`
	Listings   map[string]*shpListing  `json:"listings"`
	Auctions   map[string]*shpAuction  `json:"auctions"`
	Trades     map[string]*shpTrade    `json:"trades"`
	Reviews    []*shpReview            `json:"reviews"`
	Notifies   map[string][]*shpNotify `json:"notifies"`
	PriceHist  map[string][]int64      `json:"priceHist"`
	Vouchers   map[string]int          `json:"vouchers"` // name -> % giảm dùng 1 lần
	Loyalty    map[string]int          `json:"loyalty"`
	FlashUntil map[string]int64        `json:"flashUntil"` // owner -> ms
	ManipFlags []string                `json:"manipFlags"`
	Audit      []string                `json:"audit"`
}

var (
	shpMu   sync.Mutex
	shpData *shpStore
	shpFile string
)

func shpLoadLocked() *shpStore {
	if shpData != nil {
		return shpData
	}
	shpFile = os.Getenv("SHOPPRO_DATA_FILE")
	if shpFile == "" {
		shpFile = "./hangrong-shoppro.json"
	}
	shpData = &shpStore{
		Shops: map[string]*shpShop{}, TxIDs: map[string]bool{},
		Listings: map[string]*shpListing{}, Auctions: map[string]*shpAuction{},
		Trades: map[string]*shpTrade{}, Notifies: map[string][]*shpNotify{},
		PriceHist: map[string][]int64{}, Vouchers: map[string]int{},
		Loyalty: map[string]int{}, FlashUntil: map[string]int64{},
	}
	if raw, err := os.ReadFile(shpFile); err == nil {
		_ = json.Unmarshal(raw, shpData)
	}
	if shpData.Shops == nil {
		shpData.Shops = map[string]*shpShop{}
	}
	if shpData.TxIDs == nil {
		shpData.TxIDs = map[string]bool{}
	}
	if shpData.Listings == nil {
		shpData.Listings = map[string]*shpListing{}
	}
	if shpData.Auctions == nil {
		shpData.Auctions = map[string]*shpAuction{}
	}
	if shpData.Trades == nil {
		shpData.Trades = map[string]*shpTrade{}
	}
	if shpData.Notifies == nil {
		shpData.Notifies = map[string][]*shpNotify{}
	}
	if shpData.PriceHist == nil {
		shpData.PriceHist = map[string][]int64{}
	}
	if shpData.Vouchers == nil {
		shpData.Vouchers = map[string]int{}
	}
	if shpData.Loyalty == nil {
		shpData.Loyalty = map[string]int{}
	}
	if shpData.FlashUntil == nil {
		shpData.FlashUntil = map[string]int64{}
	}
	return shpData
}

func shpSaveLocked() {
	if shpData == nil {
		return
	}
	if len(shpData.Ledger) > 5000 {
		shpData.Ledger = shpData.Ledger[len(shpData.Ledger)-5000:]
	}
	raw, err := json.MarshalIndent(shpData, "", " ")
	if err != nil {
		return
	}
	tmp := shpFile + ".tmp"
	if os.WriteFile(tmp, raw, 0o600) == nil {
		_ = os.Rename(tmp, shpFile)
	}
}

func shpNotifyLocked(st *shpStore, to, kind, from, text string, now time.Time) {
	st.Notifies[to] = append([]*shpNotify{{ID: socID("shp"), Kind: kind, From: from,
		Text: text, TS: now.UnixMilli()}}, st.Notifies[to]...)
	if len(st.Notifies[to]) > 100 {
		st.Notifies[to] = st.Notifies[to][:100]
	}
}

func shpLedgerLocked(st *shpStore, txID, kind, from, to, itemID string, qty int, amount int64, now time.Time) {
	st.Ledger = append(st.Ledger, &shpLedger{ID: socID("led"), TxID: txID, Kind: kind,
		From: from, To: to, ItemID: itemID, Qty: qty, Amount: amount, TS: now.UnixMilli()})
}

func shpEffectivePrice(st *shpStore, shop *shpShop, d *shpDisplay, now time.Time) int64 {
	price := d.Price
	if d.Discount > 0 {
		price = price * int64(100-d.Discount) / 100
	}
	if st.FlashUntil[shop.Owner] > now.UnixMilli() {
		price = price * 80 / 100 // flash sale -20%
	}
	if price < 100 {
		price = 100
	}
	return price
}

// shpBuyAtomicLocked: lõi mua nguyên tử dùng cho marketplace/NPC/listing.
// Trả (total, reason). Không trừ tiền nếu không đủ hàng và ngược lại.
func (h *hub) shpBuyAtomicLocked(st *shpStore, buyer *account, sellerName, itemID string,
	qty int, unitPrice int64, txID string, now time.Time) (int64, string) {
	if txID != "" && st.TxIDs[txID] {
		return 0, "duplicate"
	}
	seller, _ := h.accountByNameLocked(sellerName)
	if seller == nil || buyer.Name == sellerName {
		return 0, "bad_seller"
	}
	if qty <= 0 || qty > 500 {
		return 0, "bad_qty"
	}
	if seller.Inventory[itemID] < qty {
		return 0, "out_of_stock"
	}
	total := unitPrice * int64(qty)
	if buyer.Cash < total {
		return 0, "not_enough_cash"
	}
	// Nguyên tử: mọi validate xong mới đổi tiền/hàng.
	buyer.Cash -= total
	seller.Cash += total
	seller.Inventory[itemID] -= qty
	if buyer.Inventory == nil {
		buyer.Inventory = map[string]int{}
	}
	buyer.Inventory[itemID] += qty
	if txID != "" {
		st.TxIDs[txID] = true
	}
	shpLedgerLocked(st, txID, "buy", buyer.Name, sellerName, itemID, qty, total, now)
	st.Loyalty[buyer.Name] += int(total / 10000)
	return total, ""
}

func (h *hub) shopProLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	shpMu.Lock()
	defer shpMu.Unlock()
	st := shpLoadLocked()
	me := p.account
	myName := me.Name
	myShop := st.Shops[myName]
	targetAcc, _ := h.accountByNameLocked(msg.Target)

	switch msg.Action {
	case "shpShopCreate":
		if myShop != nil {
			return errReply(msg.Action, "already_shop"), nil
		}
		if !containsStr(shpShopTypes, msg.ID) {
			return errReply(msg.Action, "bad_shop_type"), nil
		}
		name := truncateRunes(strings.TrimSpace(msg.Text), 40)
		if name == "" {
			name = "Gian hàng " + myName
		}
		shop := &shpShop{Owner: myName, Name: name, Type: msg.ID, Level: 1,
			District: msg.Channel, CreatedAt: now.UnixMilli()}
		st.Shops[myName] = shop
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"shop": shop, "types": shpShopTypes}), nil

	case "shpShopUpgrade":
		if myShop == nil {
			return errReply(msg.Action, "no_shop"), nil
		}
		cost := int64(myShop.Level) * 100000
		if me.Cash < cost {
			return errReply(msg.Action, "not_enough_cash"), nil
		}
		me.Cash -= cost
		myShop.Level++
		shpLedgerLocked(st, msg.TxID, "upgrade", myName, "system", "", 0, cost, now)
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"shop": myShop, "cash": me.Cash}), nil

	case "shpEmployeeHire":
		if myShop == nil {
			return errReply(msg.Action, "no_shop"), nil
		}
		if len(myShop.Employees) >= myShop.Level*2 {
			return errReply(msg.Action, "employee_full"), nil
		}
		cost := int64(50000)
		if me.Cash < cost {
			return errReply(msg.Action, "not_enough_cash"), nil
		}
		me.Cash -= cost
		name := truncateRunes(strings.TrimSpace(msg.Text), 30)
		if name == "" {
			name = fmt.Sprintf("Nhân viên %d", len(myShop.Employees)+1)
		}
		myShop.Employees = append(myShop.Employees, name)
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"shop": myShop, "cash": me.Cash}), nil

	case "shpWholesale":
		// Chợ đầu mối: nhập hàng giá sỉ server, vào kho thật.
		price, ok := shpWholesale[msg.ItemID]
		if !ok {
			return okReply(msg.Action, map[string]any{"catalog": shpWholesale,
				"categories": shpCategories}), nil
		}
		if msg.Qty <= 0 || msg.Qty > 500 {
			return errReply(msg.Action, "bad_qty"), nil
		}
		total := price * int64(msg.Qty)
		if me.Cash < total {
			return errReply(msg.Action, "not_enough_cash"), nil
		}
		if msg.TxID != "" && st.TxIDs[msg.TxID] {
			return okReply(msg.Action, map[string]any{"duplicate": true}), nil
		}
		me.Cash -= total
		if me.Inventory == nil {
			me.Inventory = map[string]int{}
		}
		me.Inventory[msg.ItemID] += msg.Qty
		if msg.TxID != "" {
			st.TxIDs[msg.TxID] = true
		}
		shpLedgerLocked(st, msg.TxID, "wholesale", myName, "cho-dau-moi", msg.ItemID, msg.Qty, total, now)
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"cash": me.Cash, "total": total,
			"stock": me.Inventory[msg.ItemID]}), nil

	case "shpDisplaySet":
		// Trưng bày: qty không vượt tồn kho, giá chống thao túng
		// (0,2x–5x giá gốc), slot grid snap chống chồng.
		if myShop == nil {
			return errReply(msg.Action, "no_shop"), nil
		}
		if !containsStr(shpCategories, msg.Channel) {
			return errReply(msg.Action, "bad_category"), nil
		}
		if msg.Qty < 0 || msg.Qty > me.Inventory[msg.ItemID] {
			return errReply(msg.Action, "over_stock"), nil
		}
		price := int64(msg.Cash)
		base := shpBasePrice(msg.ItemID)
		if price < base/5 || price > base*5 {
			st.ManipFlags = append(st.ManipFlags,
				fmt.Sprintf("%s %s price %d base %d", myName, msg.ItemID, price, base))
			return errReply(msg.Action, "price_manipulation"), nil
		}
		slot := msg.Qty // qty dùng làm số lượng; slot lấy từ ID số nếu có
		_ = slot
		for _, d := range myShop.Displays {
			if d.ItemID == msg.ItemID {
				d.Qty, d.Price, d.Category = msg.Qty, price, msg.Channel
				d.Discount = 0
				if msg.Accept {
					d.Featured = true
				}
				st.PriceHist[msg.ItemID] = append(st.PriceHist[msg.ItemID], price)
				shpSaveLocked()
				return okReply(msg.Action, map[string]any{"shop": myShop}), nil
			}
		}
		if len(myShop.Displays) >= 6+myShop.Level*4 {
			return errReply(msg.Action, "shelf_full"), nil
		}
		myShop.Displays = append(myShop.Displays, &shpDisplay{ItemID: msg.ItemID,
			Category: msg.Channel, Qty: msg.Qty, Price: price,
			Slot: len(myShop.Displays), Featured: msg.Accept})
		st.PriceHist[msg.ItemID] = append(st.PriceHist[msg.ItemID], price)
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"shop": myShop}), nil

	case "shpPricing":
		// id=discount|flash|combo; discount % cho 1 mặt hàng, flash 1 giờ.
		if myShop == nil {
			return errReply(msg.Action, "no_shop"), nil
		}
		switch msg.ID {
		case "discount":
			for _, d := range myShop.Displays {
				if d.ItemID == msg.ItemID {
					if msg.Qty < 0 || msg.Qty > 70 {
						return errReply(msg.Action, "bad_discount"), nil
					}
					d.Discount = msg.Qty
				}
			}
		case "flash":
			st.FlashUntil[myName] = now.Add(time.Hour).UnixMilli()
		case "combo":
			// Combo: giảm 10% mọi mặt hàng khi mua kèm (áp discount sàn).
			for _, d := range myShop.Displays {
				if d.Discount < 10 {
					d.Discount = 10
				}
			}
		default:
			return errReply(msg.Action, "bad_op"), nil
		}
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"shop": myShop,
			"flashUntil": st.FlashUntil[myName]}), nil

	case "shpMarketSearch":
		// Nearby/Friend/Popular/Recommended/Featured/Best Deals.
		mode := msg.Channel
		type entry struct {
			Owner  string `json:"owner"`
			Shop   string `json:"shop"`
			Item   string `json:"itemId"`
			Qty    int    `json:"qty"`
			Price  int64  `json:"price"`
			Base   int64  `json:"basePrice"`
			Dist   string `json:"district"`
			Sales  int64  `json:"sales"`
			Feat   bool   `json:"featured"`
			Online bool   `json:"online"`
		}
		var out []entry
		for _, shop := range st.Shops {
			if shop.Owner == myName {
				continue
			}
			acc, _ := h.accountByNameLocked(shop.Owner)
			online := false
			if acc != nil {
				online, _ = h.onlineInfoLocked(acc)
			}
			for _, d := range shop.Displays {
				if d.Qty <= 0 {
					continue
				}
				if msg.Q != "" && !strings.Contains(d.ItemID, strings.ToLower(msg.Q)) {
					continue
				}
				if mode == "friend" && !containsStr(me.Friends, shop.Owner) {
					continue
				}
				if mode == "featured" && !d.Featured {
					continue
				}
				out = append(out, entry{Owner: shop.Owner, Shop: shop.Name,
					Item: d.ItemID, Qty: d.Qty, Price: shpEffectivePrice(st, shop, d, now),
					Base: shpBasePrice(d.ItemID), Dist: shop.District,
					Sales: shop.Sales, Feat: d.Featured, Online: online})
			}
		}
		switch mode {
		case "popular":
			sort.Slice(out, func(i, j int) bool { return out[i].Sales > out[j].Sales })
		case "best-deals", "recommended":
			sort.Slice(out, func(i, j int) bool {
				return float64(out[i].Price)/float64(out[i].Base) <
					float64(out[j].Price)/float64(out[j].Base)
			})
		case "nearby":
			sort.Slice(out, func(i, j int) bool {
				return out[i].Dist == p.area && out[j].Dist != p.area
			})
		}
		if len(out) > 60 {
			out = out[:60]
		}
		return okReply(msg.Action, map[string]any{"results": out}), nil

	case "shpBuy":
		// Mua ở shop người chơi: giá server từ display, nguyên tử.
		if msg.TxID != "" && st.TxIDs[msg.TxID] {
			return okReply(msg.Action, map[string]any{"duplicate": true}), nil
		}
		shop := st.Shops[msg.Target]
		if shop == nil {
			return errReply(msg.Action, "no_shop"), nil
		}
		var disp *shpDisplay
		for _, d := range shop.Displays {
			if d.ItemID == msg.ItemID {
				disp = d
			}
		}
		if disp == nil || disp.Qty < msg.Qty {
			return errReply(msg.Action, "out_of_stock"), nil
		}
		unit := shpEffectivePrice(st, shop, disp, now)
		if v := st.Vouchers[myName]; v > 0 {
			unit = unit * int64(100-v) / 100
		}
		total, reason := h.shpBuyAtomicLocked(st, me, msg.Target, msg.ItemID,
			msg.Qty, unit, msg.TxID, now)
		if reason == "duplicate" {
			return okReply(msg.Action, map[string]any{"duplicate": true}), nil
		}
		if reason != "" {
			return errReply(msg.Action, reason), nil
		}
		disp.Qty -= msg.Qty
		shop.Sales += total
		shop.Orders++
		if st.Vouchers[myName] > 0 {
			delete(st.Vouchers, myName)
		}
		order := &shpOrder{ID: socID("ord"), Buyer: myName, Seller: msg.Target,
			ItemID: msg.ItemID, Qty: msg.Qty, Total: total, Status: "confirmed",
			TS: now.UnixMilli()}
		st.Orders = append(st.Orders, order)
		shpNotifyLocked(st, msg.Target, "sale", myName,
			fmt.Sprintf("%s mua %s x%d, bạn nhận %dđ", myName, msg.ItemID, msg.Qty, total), now)
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"cash": me.Cash, "total": total,
				"order": order}), h.shpPushNameLocked(msg.Target,
				map[string]any{"event": "SHOP_SALE", "from": myName, "total": total})

	case "shpNpcCustomer":
		// Khách NPC mua ở shop mình: server quyết loại khách + món + trả tiền
		// vào ví thật, trừ kho thật (không tiền giả).
		if myShop == nil || len(myShop.Displays) == 0 {
			return errReply(msg.Action, "no_display"), nil
		}
		kind := shpNpcKinds[now.Unix()%int64(len(shpNpcKinds))]
		for _, d := range myShop.Displays {
			if d.Qty > 0 && me.Inventory[d.ItemID] > 0 {
				unit := shpEffectivePrice(st, myShop, d, now)
				me.Inventory[d.ItemID]--
				d.Qty--
				me.Cash += unit
				myShop.Sales += unit
				myShop.Orders++
				shpLedgerLocked(st, msg.TxID, "npc-sale", kind, myName, d.ItemID, 1, unit, now)
				shpSaveLocked()
				return okReply(msg.Action, map[string]any{"npc": kind,
					"itemId": d.ItemID, "total": unit, "cash": me.Cash}), nil
			}
		}
		return errReply(msg.Action, "out_of_stock"), nil

	case "shpListingCreate":
		// Đăng sàn: khóa vật phẩm khỏi kho ngay (escrow).
		price := int64(msg.Cash)
		if msg.Qty <= 0 || me.Inventory[msg.ItemID] < msg.Qty || price <= 0 {
			return errReply(msg.Action, "bad_listing"), nil
		}
		me.Inventory[msg.ItemID] -= msg.Qty
		l := &shpListing{ID: socID("lst"), Seller: myName, ItemID: msg.ItemID,
			Qty: msg.Qty, Price: price, TS: now.UnixMilli()}
		st.Listings[l.ID] = l
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"listing": l}), nil

	case "shpListingBuy":
		l := st.Listings[msg.ID]
		if l == nil || l.Seller == myName {
			return errReply(msg.Action, "not_found"), nil
		}
		if msg.TxID != "" && st.TxIDs[msg.TxID] {
			return okReply(msg.Action, map[string]any{"duplicate": true}), nil
		}
		total := l.Price * int64(l.Qty)
		if me.Cash < total {
			return errReply(msg.Action, "not_enough_cash"), nil
		}
		seller, _ := h.accountByNameLocked(l.Seller)
		me.Cash -= total
		if seller != nil {
			seller.Cash += total
		}
		if me.Inventory == nil {
			me.Inventory = map[string]int{}
		}
		me.Inventory[l.ItemID] += l.Qty
		if msg.TxID != "" {
			st.TxIDs[msg.TxID] = true
		}
		shpLedgerLocked(st, msg.TxID, "listing-buy", myName, l.Seller, l.ItemID, l.Qty, total, now)
		shpNotifyLocked(st, l.Seller, "listing_sale", myName,
			fmt.Sprintf("%s mua listing %s, bạn nhận %dđ", myName, l.ItemID, total), now)
		delete(st.Listings, l.ID)
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"cash": me.Cash, "total": total}), nil

	case "shpListingCancel":
		l := st.Listings[msg.ID]
		if l == nil || l.Seller != myName {
			return errReply(msg.Action, "not_found"), nil
		}
		me.Inventory[l.ItemID] += l.Qty
		delete(st.Listings, l.ID)
		shpSaveLocked()
		return okReply(msg.Action, nil), nil

	case "shpAuctionCreate":
		if msg.Qty <= 0 || me.Inventory[msg.ItemID] < msg.Qty || msg.Cash <= 0 {
			return errReply(msg.Action, "bad_auction"), nil
		}
		me.Inventory[msg.ItemID] -= msg.Qty
		a := &shpAuction{ID: socID("auc"), Seller: myName, ItemID: msg.ItemID,
			Qty: msg.Qty, Start: int64(msg.Cash),
			EndsAt: now.Add(time.Hour).UnixMilli()}
		st.Auctions[a.ID] = a
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"auction": a}), nil

	case "shpAuctionBid":
		a := st.Auctions[msg.ID]
		if a == nil || a.Settled || a.Seller == myName {
			return errReply(msg.Action, "not_found"), nil
		}
		if now.UnixMilli() > a.EndsAt {
			return errReply(msg.Action, "auction_ended"), nil
		}
		bid := int64(msg.Cash)
		minBid := a.Start
		if a.BestBid > 0 {
			minBid = a.BestBid + 1000
		}
		if bid < minBid {
			return errReply(msg.Action, "bid_too_low"), nil
		}
		if me.Cash < bid {
			return errReply(msg.Action, "not_enough_cash"), nil
		}
		a.BestBid, a.BestBy = bid, myName
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"auction": a}), nil

	case "shpAuctionSettle":
		a := st.Auctions[msg.ID]
		if a == nil || a.Settled {
			return errReply(msg.Action, "not_found"), nil
		}
		if now.UnixMilli() < a.EndsAt && a.Seller != myName {
			return errReply(msg.Action, "auction_running"), nil
		}
		a.Settled = true
		seller, _ := h.accountByNameLocked(a.Seller)
		if a.BestBy == "" {
			if seller != nil {
				seller.Inventory[a.ItemID] += a.Qty
			}
			shpSaveLocked()
			return okReply(msg.Action, map[string]any{"sold": false}), nil
		}
		buyer, _ := h.accountByNameLocked(a.BestBy)
		if buyer == nil || buyer.Cash < a.BestBid {
			if seller != nil {
				seller.Inventory[a.ItemID] += a.Qty
			}
			shpSaveLocked()
			return okReply(msg.Action, map[string]any{"sold": false,
				"reason": "buyer_no_cash"}), nil
		}
		buyer.Cash -= a.BestBid
		if seller != nil {
			seller.Cash += a.BestBid
		}
		if buyer.Inventory == nil {
			buyer.Inventory = map[string]int{}
		}
		buyer.Inventory[a.ItemID] += a.Qty
		shpLedgerLocked(st, "", "auction", a.BestBy, a.Seller, a.ItemID, a.Qty, a.BestBid, now)
		shpNotifyLocked(st, a.BestBy, "auction_win", a.Seller,
			"Bạn thắng đấu giá "+a.ItemID, now)
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"sold": true, "total": a.BestBid}), nil

	case "shpTradeCreate":
		if targetAcc == nil || msg.Target == myName {
			return errReply(msg.Action, "bad_target"), nil
		}
		tr := &shpTrade{ID: socID("trd"), A: myName, B: msg.Target,
			OfferA: map[string]int{}, OfferB: map[string]int{}}
		st.Trades[tr.ID] = tr
		shpNotifyLocked(st, msg.Target, "trade", myName, myName+" mời trao đổi trực tiếp", now)
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"trade": tr}), nil

	case "shpTradeOffer":
		tr := st.Trades[msg.ID]
		if tr == nil || tr.Done || (tr.A != myName && tr.B != myName) {
			return errReply(msg.Action, "not_found"), nil
		}
		// Đổi offer -> hủy khóa/xác nhận cả 2 (chống tráo hàng phút chót).
		tr.LockA, tr.LockB, tr.ConfirmA, tr.ConfirmB = false, false, false, false
		offer := map[string]int{}
		if msg.ItemID != "" && msg.Qty > 0 {
			if me.Inventory[msg.ItemID] < msg.Qty {
				return errReply(msg.Action, "not_enough_item"), nil
			}
			offer[msg.ItemID] = msg.Qty
		}
		if tr.A == myName {
			tr.OfferA, tr.CashA = offer, int64(msg.Cash)
		} else {
			tr.OfferB, tr.CashB = offer, int64(msg.Cash)
		}
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"trade": tr}), nil

	case "shpTradeLock":
		tr := st.Trades[msg.ID]
		if tr == nil || tr.Done {
			return errReply(msg.Action, "not_found"), nil
		}
		if tr.A == myName {
			tr.LockA = true
		} else if tr.B == myName {
			tr.LockB = true
		} else {
			return errReply(msg.Action, "not_party"), nil
		}
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"trade": tr}), nil

	case "shpTradeConfirm":
		tr := st.Trades[msg.ID]
		if tr == nil || tr.Done || !tr.LockA || !tr.LockB {
			return errReply(msg.Action, "not_locked"), nil
		}
		if tr.A == myName {
			tr.ConfirmA = true
		} else if tr.B == myName {
			tr.ConfirmB = true
		} else {
			return errReply(msg.Action, "not_party"), nil
		}
		if tr.ConfirmA && tr.ConfirmB {
			accA, _ := h.accountByNameLocked(tr.A)
			accB, _ := h.accountByNameLocked(tr.B)
			if accA == nil || accB == nil || accA.Cash < tr.CashA || accB.Cash < tr.CashB {
				return errReply(msg.Action, "not_enough_cash"), nil
			}
			for item, qty := range tr.OfferA {
				if accA.Inventory[item] < qty {
					return errReply(msg.Action, "not_enough_item"), nil
				}
			}
			for item, qty := range tr.OfferB {
				if accB.Inventory[item] < qty {
					return errReply(msg.Action, "not_enough_item"), nil
				}
			}
			accA.Cash += tr.CashB - tr.CashA
			accB.Cash += tr.CashA - tr.CashB
			for item, qty := range tr.OfferA {
				accA.Inventory[item] -= qty
				accB.Inventory[item] += qty
			}
			for item, qty := range tr.OfferB {
				accB.Inventory[item] -= qty
				accA.Inventory[item] += qty
			}
			tr.Done = true
			shpLedgerLocked(st, tr.ID, "trade", tr.A, tr.B, "", 0, tr.CashA, now)
		}
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"trade": tr}), nil

	case "shpOrderAdvance":
		// 9 trạng thái; người bán/giao hàng đẩy bước, hủy hoàn tiền.
		order := []string{"pending", "confirmed", "preparing", "shipping",
			"delivered", "completed"}
		for _, o := range st.Orders {
			if o.ID != msg.ID {
				continue
			}
			if msg.Channel == "cancel" {
				if o.Status == "completed" || o.Status == "cancelled" {
					return errReply(msg.Action, "cannot_cancel"), nil
				}
				buyer, _ := h.accountByNameLocked(o.Buyer)
				seller, _ := h.accountByNameLocked(o.Seller)
				if buyer != nil && seller != nil && seller.Cash >= o.Total &&
					buyer.Inventory[o.ItemID] >= o.Qty {
					seller.Cash -= o.Total
					buyer.Cash += o.Total
					buyer.Inventory[o.ItemID] -= o.Qty
					seller.Inventory[o.ItemID] += o.Qty
					o.Status = "refunded"
				} else {
					o.Status = "disputed"
				}
				shpSaveLocked()
				return okReply(msg.Action, map[string]any{"order": o}), nil
			}
			for i, s := range order {
				if o.Status == s && i+1 < len(order) {
					o.Status = order[i+1]
					break
				}
			}
			shpNotifyLocked(st, o.Buyer, "delivery", o.Seller,
				"Đơn "+o.ID+" -> "+o.Status, now)
			shpSaveLocked()
			return okReply(msg.Action, map[string]any{"order": o}), nil
		}
		return errReply(msg.Action, "not_found"), nil

	case "shpReview":
		// Chỉ đánh giá sau giao dịch thật (ledger có tx buyer->seller).
		if targetAcc == nil || msg.Qty < 1 || msg.Qty > 5 {
			return errReply(msg.Action, "bad_review"), nil
		}
		real := false
		for _, l := range st.Ledger {
			if l.From == myName && l.To == msg.Target {
				real = true
			}
		}
		if !real {
			return errReply(msg.Action, "no_real_transaction"), nil
		}
		st.Reviews = append(st.Reviews, &shpReview{From: myName, To: msg.Target,
			Stars: msg.Qty, Text: truncateRunes(msg.Text, 120), TxID: msg.TxID,
			TS: now.UnixMilli()})
		shpSaveLocked()
		return okReply(msg.Action, nil), nil

	case "shpVoucherClaim":
		// Loyalty 100 điểm đổi voucher giảm 10%.
		if st.Loyalty[myName] < 100 {
			return errReply(msg.Action, "not_enough_loyalty"), nil
		}
		st.Loyalty[myName] -= 100
		st.Vouchers[myName] = 10
		shpSaveLocked()
		return okReply(msg.Action, map[string]any{"voucher": 10,
			"loyalty": st.Loyalty[myName]}), nil

	case "shpHistory":
		var mine []*shpLedger
		for i := len(st.Ledger) - 1; i >= 0 && len(mine) < 50; i-- {
			if st.Ledger[i].From == myName || st.Ledger[i].To == myName {
				mine = append(mine, st.Ledger[i])
			}
		}
		var orders []*shpOrder
		for _, o := range st.Orders {
			if o.Buyer == myName || o.Seller == myName {
				orders = append(orders, o)
			}
		}
		return okReply(msg.Action, map[string]any{"ledger": mine, "orders": orders,
			"loyalty": st.Loyalty[myName], "voucher": st.Vouchers[myName],
			"priceHist": st.PriceHist}), nil

	case "shpNotifyList":
		list := st.Notifies[myName]
		unread := 0
		for _, n := range list {
			if !n.Read {
				unread++
			}
		}
		return okReply(msg.Action, map[string]any{"notifies": list, "unread": unread}), nil

	case "shpMyShop":
		return okReply(msg.Action, map[string]any{"shop": myShop,
			"types": shpShopTypes, "categories": shpCategories,
			"wholesale": shpWholesale, "npcKinds": shpNpcKinds}), nil
	}
	return errReply(msg.Action, "unknown_action"), nil
}

func (h *hub) shpPushNameLocked(name string, fields map[string]any) []outMsg {
	acc, _ := h.accountByNameLocked(name)
	if acc == nil {
		return nil
	}
	players := h.playersOfLocked(acc)
	if len(players) == 0 {
		return nil
	}
	return []outMsg{{to: players, payload: eventMsg(fields)}}
}

// ---------- REST /shop-pro/* + /marketplace/* (cần nối mux) ----------

func (h *hub) handleShopProHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	shpMu.Lock()
	defer shpMu.Unlock()
	st := shpLoadLocked()
	h.mu.Lock()
	defer h.mu.Unlock()
	switch {
	case (r.URL.Path == "/marketplace/shops" || r.URL.Path == "/shop-pro/shops") && r.Method == http.MethodGet:
		var shops []*shpShop
		for _, s := range st.Shops {
			shops = append(shops, s)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "shops": shops})
	case r.URL.Path == "/shop-pro/admin/overview" && r.Method == http.MethodGet:
		token := os.Getenv("SHOPPRO_ADMIN_TOKEN")
		if token == "" || r.Header.Get("X-ShopPro-Admin") != token {
			w.WriteHeader(http.StatusForbidden)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "reason": "forbidden"})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true,
			"shops": len(st.Shops), "ledger": len(st.Ledger),
			"orders": len(st.Orders), "listings": len(st.Listings),
			"auctions": len(st.Auctions), "manipFlags": st.ManipFlags,
			"audit": st.Audit})
	default:
		w.WriteHeader(http.StatusNotFound)
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "reason": "not_found"})
	}
}
