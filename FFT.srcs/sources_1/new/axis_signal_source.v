`timescale 1 ns / 1 ps

module axis_signal_source #(
    parameter integer FRAME_WORDS = 1024
)(
    input  wire        aclk,
    input  wire        aresetn,
    input  wire        source_start,
    input  wire        wave_sel,

    output reg [31:0]  m_axis_tdata,
    output reg         m_axis_tvalid,
    input  wire        m_axis_tready,
    output reg         m_axis_tlast
);

    reg [15:0] word_index;
    reg        active;
    reg        source_start_d;

    wire start_pulse;

    assign start_pulse = source_start && !source_start_d;

    function [15:0] ramp_value;
        input [15:0] index;
        begin
            ramp_value = {index[7:0], 8'h00};
        end
    endfunction

    function [15:0] triangle_value;
        input [15:0] index;
        begin
            triangle_value = index[9] ? ~{index[8:0], 7'b0}
                                      :  {index[8:0], 7'b0};
        end
    endfunction

    function [31:0] pack_sample;
        input [15:0] index;
        begin
            pack_sample = wave_sel ? {ramp_value(index), triangle_value(index)}
                                   : {triangle_value(index), ramp_value(index)};
        end
    endfunction

    always @(posedge aclk) begin
        if (!aresetn) begin
            word_index     <= 16'd0;
            active         <= 1'b0;
            source_start_d <= 1'b0;
            m_axis_tdata   <= 32'd0;
            m_axis_tvalid  <= 1'b0;
            m_axis_tlast   <= 1'b0;
        end else begin
            source_start_d <= source_start;

            if (!active) begin
                m_axis_tvalid <= 1'b0;
                m_axis_tlast  <= 1'b0;

                if (start_pulse && m_axis_tready) begin
                    active        <= 1'b1;
                    word_index    <= 16'd0;
                    m_axis_tdata  <= pack_sample(16'd0);
                    m_axis_tvalid <= 1'b1;
                    m_axis_tlast  <= (FRAME_WORDS == 1);
                end
            end else if (m_axis_tvalid && m_axis_tready) begin
                if (word_index == FRAME_WORDS - 1) begin
                    active        <= 1'b0;
                    m_axis_tvalid <= 1'b0;
                    m_axis_tlast  <= 1'b0;
                end else begin
                    word_index   <= word_index + 16'd1;
                    m_axis_tdata <= pack_sample(word_index + 16'd1);
                    m_axis_tlast <= ((word_index + 16'd1) == FRAME_WORDS - 1);
                end
            end
        end
    end

endmodule
