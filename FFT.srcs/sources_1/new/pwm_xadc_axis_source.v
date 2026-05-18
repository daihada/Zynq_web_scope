`timescale 1 ns / 1 ps

module pwm_xadc_axis_source #(
    parameter integer FRAME_WORDS = 1024,
    parameter integer SAMPLE_DIV  = 2500
)(
    input  wire        aclk,
    input  wire        aresetn,
    input  wire        source_start,
    input  wire        wave_btn,

    output reg         analog_pwm_out,

    output reg  [6:0]  xadc_daddr_in,
    output reg         xadc_den_in,
    output wire [15:0] xadc_di_in,
    output wire        xadc_dwe_in,
    input  wire [15:0] xadc_do_out,
    input  wire        xadc_drdy_out,

    output reg  [31:0] m_axis_tdata,
    output reg         m_axis_tvalid,
    input  wire        m_axis_tready,
    output reg         m_axis_tlast
);

    localparam [6:0] XADC_VAUX2_ADDR = 7'h12;

    reg        source_start_d;
    wire       start_pulse;

    reg [31:0] phase_acc;
    reg [31:0] phase_step;
    reg [7:0]  pwm_cnt;
    reg [1:0]  wave_mode;
    reg [2:0]  freq_sel;

    reg [15:0] sample_index;
    reg [15:0] sample_div_cnt;
    reg        active;
    reg        waiting_drdy;

    reg [15:0] ms_div_cnt;
    reg        ms_tick;
    reg [2:0]  btn_sync;
    reg        btn_state;
    reg        btn_last_state;
    reg [4:0]  btn_stable_ms;
    reg [15:0] press_ms;

    wire       btn_raw_pressed;
    wire [7:0] phase8;
    wire [7:0] ramp8;
    wire [7:0] triangle8;
    wire [7:0] square8;
    wire [7:0] sine8;
    wire [7:0] wave8;
    wire [15:0] expected_sample;
    wire [15:0] adc_sample;

    assign start_pulse = source_start && !source_start_d;
    assign xadc_di_in  = 16'd0;
    assign xadc_dwe_in = 1'b0;

    assign btn_raw_pressed = ~btn_sync[2];

    assign phase8 = phase_acc[31:24];
    assign ramp8 = phase8;
    assign triangle8 = phase8[7] ? (8'hff - {phase8[6:0], 1'b0})
                                 : {phase8[6:0], 1'b0};
    assign square8 = phase8[7] ? 8'hdf : 8'h20;
    assign sine8 = sine_lut(phase8[7:3]);

    assign wave8 = (wave_mode == 2'd0) ? sine8 :
                   (wave_mode == 2'd1) ? triangle8 :
                   (wave_mode == 2'd2) ? square8 :
                                          ramp8;

    assign expected_sample = {wave8, 8'h00};
    assign adc_sample = {xadc_do_out[15:4], 4'h0};

    function [7:0] sine_lut;
        input [4:0] idx;
        begin
            case (idx)
                5'd0:  sine_lut = 8'd128;
                5'd1:  sine_lut = 8'd153;
                5'd2:  sine_lut = 8'd177;
                5'd3:  sine_lut = 8'd199;
                5'd4:  sine_lut = 8'd218;
                5'd5:  sine_lut = 8'd234;
                5'd6:  sine_lut = 8'd246;
                5'd7:  sine_lut = 8'd253;
                5'd8:  sine_lut = 8'd255;
                5'd9:  sine_lut = 8'd253;
                5'd10: sine_lut = 8'd246;
                5'd11: sine_lut = 8'd234;
                5'd12: sine_lut = 8'd218;
                5'd13: sine_lut = 8'd199;
                5'd14: sine_lut = 8'd177;
                5'd15: sine_lut = 8'd153;
                5'd16: sine_lut = 8'd128;
                5'd17: sine_lut = 8'd103;
                5'd18: sine_lut = 8'd79;
                5'd19: sine_lut = 8'd57;
                5'd20: sine_lut = 8'd38;
                5'd21: sine_lut = 8'd22;
                5'd22: sine_lut = 8'd10;
                5'd23: sine_lut = 8'd3;
                5'd24: sine_lut = 8'd1;
                5'd25: sine_lut = 8'd3;
                5'd26: sine_lut = 8'd10;
                5'd27: sine_lut = 8'd22;
                5'd28: sine_lut = 8'd38;
                5'd29: sine_lut = 8'd57;
                5'd30: sine_lut = 8'd79;
                default: sine_lut = 8'd103;
            endcase
        end
    endfunction

    always @(*) begin
        case (freq_sel)
            3'd0: phase_step = 32'd4295;     // about 50 Hz at 50 MHz
            3'd1: phase_step = 32'd8590;     // about 100 Hz
            3'd2: phase_step = 32'd17180;    // about 200 Hz
            3'd3: phase_step = 32'd42950;    // about 500 Hz
            3'd4: phase_step = 32'd85899;    // about 1 kHz
            default: phase_step = 32'd8590;
        endcase
    end

    always @(posedge aclk) begin
        if (!aresetn) begin
            phase_acc      <= 32'd0;
            pwm_cnt        <= 8'd0;
            analog_pwm_out <= 1'b0;
        end else begin
            phase_acc      <= phase_acc + phase_step;
            pwm_cnt        <= pwm_cnt + 8'd1;
            analog_pwm_out <= (pwm_cnt < wave8);
        end
    end

    always @(posedge aclk) begin
        if (!aresetn) begin
            ms_div_cnt     <= 16'd0;
            ms_tick        <= 1'b0;
            btn_sync       <= 3'b111;
            btn_state      <= 1'b0;
            btn_last_state <= 1'b0;
            btn_stable_ms  <= 5'd0;
            press_ms       <= 16'd0;
            wave_mode      <= 2'd0;
            freq_sel       <= 3'd1;
        end else begin
            btn_sync <= {btn_sync[1:0], wave_btn};

            if (ms_div_cnt == 16'd49999) begin
                ms_div_cnt <= 16'd0;
                ms_tick <= 1'b1;
            end else begin
                ms_div_cnt <= ms_div_cnt + 16'd1;
                ms_tick <= 1'b0;
            end

            if (ms_tick) begin
                btn_last_state <= btn_state;

                if (btn_raw_pressed == btn_state) begin
                    btn_stable_ms <= 5'd0;
                end else if (btn_stable_ms == 5'd20) begin
                    btn_state <= btn_raw_pressed;
                    btn_stable_ms <= 5'd0;
                end else begin
                    btn_stable_ms <= btn_stable_ms + 5'd1;
                end

                if (btn_state) begin
                    if (press_ms != 16'hffff) begin
                        press_ms <= press_ms + 16'd1;
                    end
                end else begin
                    press_ms <= 16'd0;
                end

                if (btn_last_state && !btn_state) begin
                    if (press_ms >= 16'd2000) begin
                        wave_mode <= wave_mode + 2'd1;
                    end else if (press_ms >= 16'd30) begin
                        freq_sel <= (freq_sel == 3'd4) ? 3'd0 : freq_sel + 3'd1;
                    end
                end
            end
        end
    end

    always @(posedge aclk) begin
        if (!aresetn) begin
            source_start_d <= 1'b0;
            sample_index   <= 16'd0;
            sample_div_cnt <= 16'd0;
            active         <= 1'b0;
            waiting_drdy   <= 1'b0;
            xadc_daddr_in  <= XADC_VAUX2_ADDR;
            xadc_den_in    <= 1'b0;
            m_axis_tdata   <= 32'd0;
            m_axis_tvalid  <= 1'b0;
            m_axis_tlast   <= 1'b0;
        end else begin
            source_start_d <= source_start;
            xadc_den_in <= 1'b0;

            if (!active) begin
                sample_index   <= 16'd0;
                sample_div_cnt <= 16'd0;
                waiting_drdy   <= 1'b0;
                m_axis_tvalid  <= 1'b0;
                m_axis_tlast   <= 1'b0;

                if (start_pulse) begin
                    active <= 1'b1;
                end
            end else if (m_axis_tvalid) begin
                if (m_axis_tready) begin
                    m_axis_tvalid <= 1'b0;
                    m_axis_tlast  <= 1'b0;

                    if (sample_index == FRAME_WORDS - 1) begin
                        active <= 1'b0;
                    end else begin
                        sample_index <= sample_index + 16'd1;
                    end
                end
            end else if (waiting_drdy) begin
                if (xadc_drdy_out) begin
                    waiting_drdy  <= 1'b0;
                    m_axis_tdata  <= {expected_sample, adc_sample};
                    m_axis_tvalid <= 1'b1;
                    m_axis_tlast  <= (sample_index == FRAME_WORDS - 1);
                end
            end else begin
                if (sample_div_cnt == SAMPLE_DIV - 1) begin
                    sample_div_cnt <= 16'd0;
                    xadc_daddr_in  <= XADC_VAUX2_ADDR;
                    xadc_den_in    <= 1'b1;
                    waiting_drdy   <= 1'b1;
                end else begin
                    sample_div_cnt <= sample_div_cnt + 16'd1;
                end
            end
        end
    end

endmodule
