package main

// ws.go — WebSocket tối giản, CHỈ dùng stdlib (net/http + crypto/sha1).
// Không dùng gorilla/websocket hay x/net để `go build` chạy được offline.
// Hỗ trợ đủ cho client trình duyệt: handshake RFC 6455, frame text (có mask),
// ping -> pong, close, continuation. Message nhị phân được đọc rồi bỏ qua.
//
// Tuân thủ RFC 6455 (S-P2-6): từ chối frame RSV != 0, frame client không
// mask, opcode dành riêng, control frame phân mảnh/quá dài, continuation
// lạc; trả Close frame khi client gửi Close; lỗi giao thức thì gửi Close
// 1002 (1009 nếu message quá lớn) trước khi đóng. Mọi frame hợp lệ đều
// gọi onActivity để handler gia hạn read deadline (phát hiện client chết).
//
// Ghi: MỘT write-pump goroutine cho mỗi kết nối, mọi goroutine khác chỉ
// xếp hàng không chặn (sửa disconnect hàng loạt 2026-12-12: trước đây
// tickLoop/broadcast ghi đồng bộ tuần tự, 1 client chậm chặn snapshot
// của mọi người tới hết write deadline 10s, lỗi ghi bị bỏ qua nên frame
// đứt quãng làm trình duyệt đóng 1006). Hai lớp hàng đợi:
//   - event (chat/txResult/socialResult/welcome/pong): FIFO, trần
//     eventQueueCap; đầy = client nghẽn kéo dài -> Close 1013.
//   - state (snapshot/arenaState/pvpState qua WriteState): chỉ giữ bản
//     MỚI NHẤT theo key, bản cũ chưa gửi bị bỏ (coalesce) — client chậm
//     không tích lũy snapshot cũ, không bị đá chỉ vì chậm chốc lát.
// Ping WS do pump gửi mỗi pingInterval (giữ proxy Railway không cắt
// idle, trình duyệt tự pong). Lỗi ghi bất kỳ -> đóng socket ngay (dòng
// frame đã hỏng, giữ lại chỉ làm client tự ngắt 1006).

import (
	"bufio"
	"crypto/sha1"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const wsGUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

const (
	opContinuation = 0x0
	opText         = 0x1
	opBinary       = 0x2
	opClose        = 0x8
	opPing         = 0x9
	opPong         = 0xA
)

// maxMessageBytes: message client gửi lớn hơn thì ngắt kết nối (chống spam).
const maxMessageBytes = 64 * 1024

// maxFramesPerMessage: số frame tối đa trong 1 message (chống OOM qua
// frame phân mảnh: mỗi frame nhỏ nhưng nối lại thành message khổng lồ).
const maxFramesPerMessage = 16

const (
	// pingInterval: pump gửi ping WS; đủ thưa để không tốn pin/băng
	// thông, đủ dày để proxy (Railway) không cắt kết nối idle.
	pingInterval = 20 * time.Second
	// writeDeadline: 1 frame ghi không xong trong chừng này = đường
	// xuống coi như chết; chỉ pump của client đó chờ, không ai khác.
	writeDeadline = 8 * time.Second
	// eventQueueCap: trần event FIFO chưa gửi; chạm trần mới đá (1013),
	// chậm chốc lát thì state coalesce + event chờ trong hàng đợi.
	eventQueueCap = 128
	// closeFlushGrace: Close() khi Close frame đang chờ pump gửi thì
	// hoãn đóng socket chừng này để frame kịp ra dây.
	closeFlushGrace = 600 * time.Millisecond
	// closeForceAfter: WriteClose xong mà pump kẹt ghi frame khác quá
	// chừng này thì đóng socket cưỡng bức (không treo goroutine).
	closeForceAfter = 2 * time.Second
	// sendBufferBytes: đệm gửi kernel nhỏ để pump phát hiện client chậm
	// sớm + coalesce, thay vì dồn MB snapshot cũ trong kernel/proxy.
	sendBufferBytes = 64 * 1024
)

// protoError là lỗi giao thức RFC 6455 kèm mã Close để trả cho client.
type protoError struct {
	code int
	msg  string
}

func (e *protoError) Error() string { return e.msg }

// outFrame là 1 frame đang chờ pump ghi.
type outFrame struct {
	op      byte
	payload []byte
}

// WSConn là một kết nối WebSocket đã upgrade xong. Mọi ghi đều qua
// write-pump (xem đầu file); các method Write* chỉ xếp hàng, không chặn
// người gọi. An toàn gọi đồng thời từ nhiều goroutine.
type WSConn struct {
	conn       net.Conn
	reader     *bufio.Reader
	onActivity func() // gọi sau mỗi frame hợp lệ (kể cả pong)

	mu           sync.Mutex // guards các trường dưới
	closed       bool
	closeSent    bool
	closeFlushed bool
	eventQ       chan outFrame
	closeQ       chan outFrame
	statePending map[string][]byte // key -> payload state mới nhất chưa gửi
	stateNotify  chan struct{}
	done         chan struct{}
	pumpOnce     sync.Once
	forceOnce    sync.Once

	coalesced   atomic.Int64 // số frame state cũ bị bỏ thay bản mới
	queueFull   atomic.Int64 // số lần event queue đầy (dẫn tới Close 1013)
	lastWriteOK atomic.Int64 // UnixNano lần ghi thành công gần nhất
}

// UpgradeWebSocket kiểm tra header rồi hijack kết nối HTTP thành WebSocket.
// Trả về lỗi thì handler cứ ghi HTTP error bình thường (chưa hijack).
func UpgradeWebSocket(w http.ResponseWriter, r *http.Request) (*WSConn, error) {
	if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") ||
		!strings.Contains(strings.ToLower(r.Header.Get("Connection")), "upgrade") {
		return nil, errors.New("không phải yêu cầu WebSocket (thiếu header Upgrade)")
	}
	key := strings.TrimSpace(r.Header.Get("Sec-WebSocket-Key"))
	if key == "" {
		return nil, errors.New("thiếu Sec-WebSocket-Key")
	}
	// Sec-WebSocket-Version 13 là bản duy nhất trình duyệt hiện nay dùng.
	if v := strings.TrimSpace(r.Header.Get("Sec-WebSocket-Version")); v != "" && v != "13" {
		return nil, fmt.Errorf("Sec-WebSocket-Version không hỗ trợ: %s", v)
	}
	h := sha1.Sum([]byte(key + wsGUID))
	accept := base64.StdEncoding.EncodeToString(h[:])

	hj, ok := w.(http.Hijacker)
	if !ok {
		return nil, errors.New("HTTP server không hỗ trợ Hijack")
	}
	nc, buf, err := hj.Hijack()
	if err != nil {
		return nil, fmt.Errorf("hijack thất bại: %w", err)
	}
	// Trả 101 Switching Protocols (ghi thẳng xuống socket đã hijack),
	// với deadline ghi ngắn riêng cho handshake.
	_ = nc.SetWriteDeadline(time.Now().Add(5 * time.Second))
	resp := "HTTP/1.1 101 Switching Protocols\r\n" +
		"Upgrade: websocket\r\n" +
		"Connection: Upgrade\r\n" +
		"Sec-WebSocket-Accept: " + accept + "\r\n\r\n"
	if _, err := buf.WriteString(resp); err != nil {
		nc.Close()
		return nil, err
	}
	if err := buf.Flush(); err != nil {
		nc.Close()
		return nil, err
	}
	// Xóa mọi deadline HTTP còn sót sau hijack (Read/Write timeout của
	// http.Server không được giết WebSocket); handler tự đặt read
	// deadline theo pong timeout, pump tự đặt deadline ghi từng frame.
	_ = nc.SetDeadline(time.Time{})
	if tc, ok := nc.(*net.TCPConn); ok {
		_ = tc.SetWriteBuffer(sendBufferBytes)
		_ = tc.SetNoDelay(true)
	}
	// Dùng buf.Reader của hijack (có thể đã chứa byte client gửi sớm),
	// không tạo reader mới kẻo mất dữ liệu đã đệm.
	return &WSConn{conn: nc, reader: buf.Reader}, nil
}

// SetActivityCallback đăng ký hàm gọi sau mỗi frame hợp lệ nhận được.
func (c *WSConn) SetActivityCallback(fn func()) { c.onActivity = fn }

// SetReadDeadline đặt deadline đọc (handler gia hạn theo hoạt động).
func (c *WSConn) SetReadDeadline(t time.Time) { _ = c.conn.SetReadDeadline(t) }

// Start khởi động write-pump (idempotent; Write* cũng tự gọi).
func (c *WSConn) Start() { c.ensurePump() }

func (c *WSConn) ensurePump() {
	c.mu.Lock()
	if c.eventQ == nil {
		c.eventQ = make(chan outFrame, eventQueueCap)
		c.closeQ = make(chan outFrame, 1)
		c.statePending = make(map[string][]byte)
		c.stateNotify = make(chan struct{}, 1)
		c.done = make(chan struct{})
	}
	c.mu.Unlock()
	c.pumpOnce.Do(func() { go c.pump() })
}

func (c *WSConn) isClosed() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.closed
}

// forceClose đóng socket ngay + dừng pump (idempotent).
func (c *WSConn) forceClose() {
	c.ensurePump()
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return
	}
	c.closed = true
	done := c.done
	c.mu.Unlock()
	close(done)
	c.conn.Close()
}

// Close đóng kết nối (an toàn khi gọi nhiều lần). Nếu Close frame đang
// chờ pump gửi (lỗi giao thức / bị thay session) thì hoãn đóng socket
// closeFlushGrace để frame kịp ra dây; pump gửi xong tự đóng sớm hơn.
func (c *WSConn) Close() {
	c.mu.Lock()
	pending := c.closeSent && !c.closeFlushed && !c.closed
	c.mu.Unlock()
	if pending {
		c.forceOnce.Do(func() {
			time.AfterFunc(closeFlushGrace, c.forceClose)
		})
		return
	}
	c.forceClose()
}

// enqueueEvent xếp 1 frame FIFO không chặn. Hàng đợi đầy = client nghẽn
// kéo dài: đóng 1013 (client tự reconnect + khôi phục phiên theo
// session) thay vì để hàng đợi phình vô hạn hay chặn người khác.
func (c *WSConn) enqueueEvent(op byte, payload []byte) error {
	c.ensurePump()
	if c.isClosed() {
		return errors.New("kết nối đã đóng")
	}
	select {
	case c.eventQ <- outFrame{op: op, payload: payload}:
		return nil
	default:
		c.queueFull.Add(1)
		_ = c.WriteClose(1013, "slow consumer")
		return errors.New("hàng đợi gửi đầy (client quá chậm)")
	}
}

// tryEnqueueEvent như enqueueEvent nhưng đầy thì bỏ frame (pong đáp ping:
// mất 1 pong không đáng đá client).
func (c *WSConn) tryEnqueueEvent(op byte, payload []byte) {
	c.ensurePump()
	if c.isClosed() {
		return
	}
	select {
	case c.eventQ <- outFrame{op: op, payload: payload}:
	default:
	}
}

// WriteText xếp 1 message text lớp event (không chặn người gọi).
func (c *WSConn) WriteText(payload []byte) error {
	return c.enqueueEvent(opText, payload)
}

// WriteState xếp 1 message lớp state theo key (snapshot/arenaState/
// pvpState): bản cũ cùng key chưa gửi bị thay bằng bản mới (coalesce),
// client chậm chỉ nhận trạng thái mới nhất, không tích lũy frame cũ.
func (c *WSConn) WriteState(key string, payload []byte) {
	c.ensurePump()
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return
	}
	if _, exists := c.statePending[key]; exists {
		c.coalesced.Add(1)
	}
	c.statePending[key] = payload
	c.mu.Unlock()
	select {
	case c.stateNotify <- struct{}{}:
	default:
	}
}

// WritePing xếp ping (trình duyệt tự trả pong); pump cũng tự ping đều.
func (c *WSConn) WritePing() error {
	c.tryEnqueueEvent(opPing, nil)
	return nil
}

// WriteClose gửi Close frame (tối đa 1 lần, ưu tiên trước event/state
// đang chờ) với mã + lý do, rồi đóng socket. Pump kẹt ghi frame khác
// quá closeForceAfter thì đóng cưỡng bức.
func (c *WSConn) WriteClose(code int, reason string) error {
	payload := []byte{byte(code >> 8), byte(code)}
	if len(reason) > 123 {
		reason = reason[:123]
	}
	payload = append(payload, reason...)
	return c.enqueueClose(payload)
}

// writeClosePayload trả Close frame nguyên payload của client (echo).
func (c *WSConn) writeClosePayload(payload []byte) {
	_ = c.enqueueClose(payload)
}

func (c *WSConn) enqueueClose(payload []byte) error {
	c.ensurePump()
	c.mu.Lock()
	if c.closeSent || c.closed {
		c.mu.Unlock()
		return errors.New("close đã gửi hoặc kết nối đã đóng")
	}
	c.closeSent = true
	c.mu.Unlock()
	select {
	case c.closeQ <- outFrame{op: opClose, payload: payload}:
	default:
	}
	c.forceOnce.Do(func() {
		time.AfterFunc(closeForceAfter, c.forceClose)
	})
	return nil
}

// Stats cho /health + test: số frame state đã coalesce, event queue đầy,
// độ dài hàng đợi hiện tại.
func (c *WSConn) Stats() (coalesced, queueFull int64, queuedEvents, pendingStates int) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.coalesced.Load(), c.queueFull.Load(), len(c.eventQ), len(c.statePending)
}

// pump là goroutine DUY NHẤT ghi socket. Ưu tiên: Close > event FIFO >
// state mới nhất > ping định kỳ. Lỗi ghi -> đóng kết nối ngay.
func (c *WSConn) pump() {
	ticker := time.NewTicker(pingInterval)
	defer ticker.Stop()
	for {
		// Ưu tiên không chặn: close, rồi event, rồi state.
		select {
		case f := <-c.closeQ:
			_ = c.writeFrameRaw(f.op, f.payload)
			c.mu.Lock()
			c.closeFlushed = true
			c.mu.Unlock()
			c.forceClose()
			return
		default:
		}
		select {
		case f := <-c.eventQ:
			if err := c.writeFrameRaw(f.op, f.payload); err != nil {
				c.forceClose()
				return
			}
			continue
		default:
		}
		if payload, ok := c.takeState(); ok {
			if err := c.writeFrameRaw(opText, payload); err != nil {
				c.forceClose()
				return
			}
			continue
		}
		select {
		case <-c.done:
			return
		case f := <-c.closeQ:
			_ = c.writeFrameRaw(f.op, f.payload)
			c.mu.Lock()
			c.closeFlushed = true
			c.mu.Unlock()
			c.forceClose()
			return
		case f := <-c.eventQ:
			if err := c.writeFrameRaw(f.op, f.payload); err != nil {
				c.forceClose()
				return
			}
		case <-c.stateNotify:
		case <-ticker.C:
			if err := c.writeFrameRaw(opPing, nil); err != nil {
				c.forceClose()
				return
			}
		}
	}
}

func (c *WSConn) takeState() ([]byte, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for key, payload := range c.statePending {
		delete(c.statePending, key)
		return payload, true
	}
	return nil, false
}

// writeFrameRaw ghi 1 frame (server -> client: KHÔNG mask, RFC 6455).
// CHỈ pump gọi. Header+payload gộp 1 Write để tránh frame đứt quãng.
func (c *WSConn) writeFrameRaw(opcode byte, payload []byte) error {
	_ = c.conn.SetWriteDeadline(time.Now().Add(writeDeadline))
	n := len(payload)
	frame := make([]byte, 0, n+10)
	frame = append(frame, 0x80|opcode) // FIN=1
	switch {
	case n < 126:
		frame = append(frame, byte(n))
	case n <= 0xFFFF:
		frame = append(frame, 126, byte(n>>8), byte(n))
	default:
		frame = append(frame, 127,
			byte(n>>56), byte(n>>48), byte(n>>40), byte(n>>32),
			byte(n>>24), byte(n>>16), byte(n>>8), byte(n))
	}
	frame = append(frame, payload...)
	for len(frame) > 0 {
		m, err := c.conn.Write(frame)
		if err != nil {
			return err
		}
		frame = frame[m:]
	}
	c.lastWriteOK.Store(time.Now().UnixNano())
	return nil
}

// ReadMessage đọc 1 message text hoàn chỉnh (nối continuation nếu có).
// Trả (nil, io.EOF) khi client đóng kết nối hoặc gửi frame Close
// (đã trả Close frame đáp lại theo RFC 6455).
func (c *WSConn) ReadMessage() ([]byte, error) {
	var msg []byte
	var msgOp byte
	fragmented := false
	frames := 0
	for {
		fin, op, payload, err := c.readFrame()
		if err != nil {
			var pe *protoError
			if errors.As(err, &pe) {
				_ = c.WriteClose(pe.code, pe.msg)
			}
			return nil, err
		}
		switch op {
		case opPing:
			c.tryEnqueueEvent(opPong, payload)
		case opPong:
			// Chỉ cần ghi nhận hoạt động (readFrame đã gọi onActivity).
		case opClose:
			if len(payload) == 1 {
				_ = c.WriteClose(1002, "close payload sai")
				return nil, &protoError{code: 1002, msg: "close payload 1 byte"}
			}
			c.writeClosePayload(payload)
			return nil, io.EOF
		case opContinuation:
			if !fragmented {
				_ = c.WriteClose(1002, "continuation lạc")
				return nil, &protoError{code: 1002, msg: "continuation không có frame đầu"}
			}
			frames++
			if frames > maxFramesPerMessage {
				_ = c.WriteClose(1009, "quá nhiều frame")
				return nil, &protoError{code: 1009, msg: "quá nhiều frame trong 1 message"}
			}
			msg = append(msg, payload...)
			if len(msg) > maxMessageBytes {
				_ = c.WriteClose(1009, "message quá lớn")
				return nil, &protoError{code: 1009, msg: "message vượt quá 64KB"}
			}
			if fin {
				if msgOp == opBinary {
					msg, fragmented, frames = nil, false, 0
					continue // message nhị phân: đọc rồi bỏ
				}
				return msg, nil
			}
		case opText, opBinary:
			if fragmented {
				_ = c.WriteClose(1002, "message mới khi chưa xong message cũ")
				return nil, &protoError{code: 1002, msg: "data frame trong lúc phân mảnh"}
			}
			frames = 1
			if fin {
				if op == opBinary {
					continue
				}
				return payload, nil
			}
			fragmented = true
			msgOp = op
			msg = append(msg[:0], payload...)
		}
	}
}

// readFrame đọc đúng 1 frame, kiểm tra chặt RFC 6455 phía client:
// RSV phải 0, client bắt buộc mask, opcode không dành riêng,
// control frame không phân mảnh và payload <= 125 byte.
func (c *WSConn) readFrame() (fin bool, op byte, payload []byte, err error) {
	b0, err := c.reader.ReadByte()
	if err != nil {
		return false, 0, nil, err
	}
	b1, err := c.reader.ReadByte()
	if err != nil {
		return false, 0, nil, err
	}
	if b0&0x70 != 0 {
		return false, 0, nil, &protoError{code: 1002, msg: "RSV khác 0"}
	}
	fin = b0&0x80 != 0
	op = b0 & 0x0F
	switch op {
	case opContinuation, opText, opBinary, opClose, opPing, opPong:
	default:
		return false, 0, nil, &protoError{code: 1002, msg: "opcode dành riêng"}
	}
	if op >= opClose && !fin {
		return false, 0, nil, &protoError{code: 1002, msg: "control frame phân mảnh"}
	}
	masked := b1&0x80 != 0
	if !masked {
		return false, 0, nil, &protoError{code: 1002, msg: "frame client không mask"}
	}
	length := int64(b1 & 0x7F)
	if length == 126 {
		var ext [2]byte
		if _, err := io.ReadFull(c.reader, ext[:]); err != nil {
			return false, 0, nil, err
		}
		length = int64(ext[0])<<8 | int64(ext[1])
	} else if length == 127 {
		var ext [8]byte
		if _, err := io.ReadFull(c.reader, ext[:]); err != nil {
			return false, 0, nil, err
		}
		length = 0
		for _, b := range ext {
			length = length<<8 | int64(b)
		}
		if length < 0 {
			return false, 0, nil, &protoError{code: 1002, msg: "độ dài frame âm"}
		}
	}
	if op >= opClose && length > 125 {
		return false, 0, nil, &protoError{code: 1002, msg: "control frame quá dài"}
	}
	if length > maxMessageBytes {
		return false, 0, nil, &protoError{code: 1009, msg: "frame vượt quá 64KB"}
	}
	var maskKey [4]byte
	if _, err := io.ReadFull(c.reader, maskKey[:]); err != nil {
		return false, 0, nil, err
	}
	data := make([]byte, length)
	if length > 0 {
		if _, err := io.ReadFull(c.reader, data); err != nil {
			return false, 0, nil, err
		}
		for i := range data {
			data[i] ^= maskKey[i%4]
		}
	}
	if c.onActivity != nil {
		c.onActivity()
	}
	return fin, op, data, nil
}
